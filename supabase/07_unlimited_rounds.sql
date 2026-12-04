-- ============================================================
-- HackEval Migration 07: Unlimited Rounds + Performance Indexes
-- Run this once in Supabase -> SQL Editor -> New Query
-- ============================================================

-- 1. Drop legacy "between 1 and 3" round check constraints cleanly across tables
do $$
declare
  rec record;
begin
  for rec in
    select
      c.conrelid::regclass as tbl,
      c.conname
    from pg_constraint c
    join pg_namespace n on n.oid = c.connamespace
    where n.nspname = 'public'
      and c.contype = 'c'
      and c.conrelid in (
        'public.events'::regclass,
        'public.event_rounds'::regclass,
        'public.teams'::regclass,
        'public.evaluation_criteria'::regclass,
        'public.slots'::regclass,
        'public.evaluations'::regclass
      )
      and (
        pg_get_constraintdef(c.oid) ilike '%total_rounds%'
        or pg_get_constraintdef(c.oid) ilike '%current_round%'
        or pg_get_constraintdef(c.oid) ilike '%round_number%'
        or pg_get_constraintdef(c.oid) ilike '%max_qualified_round%'
      )
  loop
    execute format('alter table %s drop constraint if exists %I', rec.tbl, rec.conname);
  end loop;
end $$;

-- 2. Re-add clean >= 1 check constraints (allows any number of rounds)
alter table public.events
  add constraint events_total_rounds_min_check check (total_rounds >= 1),
  add constraint events_current_round_min_check check (current_round >= 1);

alter table public.event_rounds
  add constraint event_rounds_round_number_min_check check (round_number >= 1);

alter table public.teams
  add constraint teams_max_qualified_round_min_check check (max_qualified_round >= 1);

alter table public.evaluation_criteria
  add constraint evaluation_criteria_round_number_min_check check (round_number >= 1);

alter table public.slots
  add constraint slots_round_number_min_check check (round_number >= 1);

alter table public.evaluations
  add constraint evaluations_round_number_min_check check (round_number >= 1);

-- 3. Set-based trigger so creating an event with many rounds seeds quickly in 2 statements
create or replace function public.seed_default_criteria()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  n_rounds integer := greatest(1, coalesce(new.total_rounds, 1));
begin
  insert into public.event_rounds (
    event_id,
    round_number,
    name,
    scoring_mode,
    criteria_status,
    status
  )
  select
    new.id,
    r,
    'Round ' || r,
    'points',
    'draft',
    case when r = 1 then 'active' else 'upcoming' end
  from generate_series(1, n_rounds) as r
  on conflict (event_id, round_number) do nothing;

  insert into public.evaluation_criteria (event_id, round_number, name, max_score, weight_percent, sort_order)
  select
    new.id,
    r,
    tmpl.name,
    10,
    20,
    tmpl.sort_order
  from generate_series(1, n_rounds) as r
  cross join (
    values
      ('Innovation', 1),
      ('Technical Depth', 2),
      ('Design/UX', 3),
      ('Impact', 4),
      ('Presentation', 5)
  ) as tmpl(name, sort_order);

  return new;
end;
$$;

-- 4. Additional composite indexes for faster evaluator, schedule, and results queries
create index if not exists idx_slots_evaluator_round
  on public.slots(evaluator_id, round_number, slot_date, start_time);

create index if not exists idx_evaluations_evaluator
  on public.evaluations(evaluator_id);

create index if not exists idx_teams_event_qual
  on public.teams(event_id, max_qualified_round);

NOTIFY pgrst, 'reload schema';
