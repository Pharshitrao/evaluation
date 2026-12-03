-- ============================================================
-- HackEval Migration 05: Multi-Round Support (Up to 3 Rounds)
-- Run this once in Supabase -> SQL Editor -> New Query
-- ============================================================

-- 0. Ensure rubric columns from Migration 04 exist (safe if already run)
alter table public.events
  add column if not exists scoring_mode text not null default 'points',
  add column if not exists rubric_title text not null default '',
  add column if not exists rubric_status text not null default 'draft',
  add column if not exists rubric_bands jsonb not null default '[
    {"id":"band-1","title":"Excellent","score":100,"sort_order":1},
    {"id":"band-2","title":"Good","score":75,"sort_order":2},
    {"id":"band-3","title":"Average","score":50,"sort_order":3},
    {"id":"band-4","title":"Below Average","score":25,"sort_order":4},
    {"id":"band-5","title":"Poor","score":0,"sort_order":5}
  ]'::jsonb;

alter table public.evaluation_criteria
  add column if not exists weight_percent numeric(5,2) not null default 20,
  add column if not exists band_descriptions jsonb not null default '{}'::jsonb;

-- 1. Add round tracking columns to events
alter table public.events
  add column if not exists total_rounds integer not null default 1
    check (total_rounds between 1 and 3),
  add column if not exists current_round integer not null default 1
    check (current_round between 1 and 3);

-- 2. Create per-round configuration table (stores criteria mode, publish status & rubric per round)
create table if not exists public.event_rounds (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  round_number integer not null check (round_number between 1 and 3),
  name text not null default 'Round 1',
  scoring_mode text not null default 'points'
    check (scoring_mode in ('points', 'rubric')),
  criteria_status text not null default 'draft'
    check (criteria_status in ('draft', 'published')),
  rubric_title text not null default '',
  rubric_bands jsonb not null default '[
    {"id":"band-1","title":"Excellent","score":100,"sort_order":1},
    {"id":"band-2","title":"Good","score":75,"sort_order":2},
    {"id":"band-3","title":"Average","score":50,"sort_order":3},
    {"id":"band-4","title":"Below Average","score":25,"sort_order":4},
    {"id":"band-5","title":"Poor","score":0,"sort_order":5}
  ]'::jsonb,
  status text not null default 'upcoming'
    check (status in ('upcoming', 'active', 'completed')),
  created_at timestamptz not null default now(),
  unique (event_id, round_number)
);

-- 3. Add round_number to criteria, slots, evaluations, and max_qualified_round to teams
alter table public.teams
  add column if not exists max_qualified_round integer not null default 1
    check (max_qualified_round between 1 and 3);

alter table public.evaluation_criteria
  add column if not exists round_number integer not null default 1
    check (round_number between 1 and 3);

alter table public.slots
  add column if not exists round_number integer not null default 1
    check (round_number between 1 and 3);

alter table public.slots
  drop constraint if exists slots_event_id_team_id_key;

alter table public.slots
  drop constraint if exists slots_event_round_team_key;

alter table public.slots
  add constraint slots_event_round_team_key unique (event_id, round_number, team_id);

alter table public.evaluations
  add column if not exists round_number integer not null default 1
    check (round_number between 1 and 3);

-- 4. Backfill Round 1 config for any existing events
insert into public.event_rounds (
  event_id,
  round_number,
  name,
  scoring_mode,
  criteria_status,
  rubric_title,
  rubric_bands,
  status
)
select
  e.id,
  1,
  'Round 1',
  coalesce(e.scoring_mode, 'points'),
  case
    when coalesce(e.scoring_mode, 'points') = 'rubric' then coalesce(e.rubric_status, 'draft')
    else 'published'
  end,
  coalesce(e.rubric_title, ''),
  coalesce(
    e.rubric_bands,
    '[
      {"id":"band-1","title":"Excellent","score":100,"sort_order":1},
      {"id":"band-2","title":"Good","score":75,"sort_order":2},
      {"id":"band-3","title":"Average","score":50,"sort_order":3},
      {"id":"band-4","title":"Below Average","score":25,"sort_order":4},
      {"id":"band-5","title":"Poor","score":0,"sort_order":5}
    ]'::jsonb
  ),
  'active'
from public.events e
on conflict (event_id, round_number) do nothing;

-- 5. Automatically seed event_rounds & criteria when a new event is created
create or replace function public.seed_default_criteria()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r integer;
begin
  for r in 1..coalesce(new.total_rounds, 1) loop
    insert into public.event_rounds (
      event_id,
      round_number,
      name,
      scoring_mode,
      criteria_status,
      status
    )
    values (
      new.id,
      r,
      'Round ' || r,
      'points',
      'draft',
      case when r = 1 then 'active' else 'upcoming' end
    )
    on conflict (event_id, round_number) do nothing;

    insert into public.evaluation_criteria (event_id, round_number, name, max_score, weight_percent, sort_order)
    values
      (new.id, r, 'Innovation', 10, 20, 1),
      (new.id, r, 'Technical Depth', 10, 20, 2),
      (new.id, r, 'Design/UX', 10, 20, 3),
      (new.id, r, 'Impact', 10, 20, 4),
      (new.id, r, 'Presentation', 10, 20, 5);
  end loop;
  return new;
end;
$$;

-- 6. Grants & RLS for event_rounds
grant all on table public.event_rounds to authenticated, service_role;

alter table public.event_rounds enable row level security;

drop policy if exists "Admins manage event rounds" on public.event_rounds;
create policy "Admins manage event rounds"
on public.event_rounds for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "Evaluators read assigned event rounds" on public.event_rounds;
create policy "Evaluators read assigned event rounds"
on public.event_rounds for select
to authenticated
using (
  exists (
    select 1 from public.evaluators e
    where e.event_id = event_rounds.event_id and e.user_id = auth.uid()
  )
);

create index if not exists idx_event_rounds_event on public.event_rounds(event_id, round_number);
create index if not exists idx_criteria_event_round on public.evaluation_criteria(event_id, round_number, sort_order);
create index if not exists idx_slots_event_round on public.slots(event_id, round_number, evaluator_id, sort_order);
create index if not exists idx_evaluations_event_round on public.evaluations(event_id, round_number);

NOTIFY pgrst, 'reload schema';
