-- ============================================================
-- HackEval Step 2A: Database Schema, Triggers & Constraints
-- Run this entire file in Supabase -> SQL Editor -> New Query
-- ============================================================

-- 1. Admin users table (stores who is allowed to log in as Admin)
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  name text not null default 'Admin',
  created_at timestamptz not null default now()
);

-- 2. Events table (Admin can organize up to 3 active events at a time)
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  event_date date,
  start_time time,
  minutes_per_team integer not null default 10 check (minutes_per_team between 1 and 180),
  gap_minutes integer not null default 2 check (gap_minutes between 0 and 60),
  status text not null default 'active' check (status in ('active', 'archived')),
  evaluation_mode text not null default 'offline' check (evaluation_mode in ('offline', 'online')),
  total_rounds integer not null default 1 check (total_rounds >= 1),
  current_round integer not null default 1 check (current_round >= 1),
  conflict_field_key text not null default '',
  scoring_mode text not null default 'points' check (scoring_mode in ('points', 'rubric')),
  rubric_title text not null default '',
  rubric_status text not null default 'draft' check (rubric_status in ('draft', 'published')),
  rubric_bands jsonb not null default '[
    {"id":"band-1","title":"Excellent","score":100,"sort_order":1},
    {"id":"band-2","title":"Good","score":75,"sort_order":2},
    {"id":"band-3","title":"Average","score":50,"sort_order":3},
    {"id":"band-4","title":"Below Average","score":25,"sort_order":4},
    {"id":"band-5","title":"Poor","score":0,"sort_order":5}
  ]'::jsonb,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Enforce max 3 active events per admin
create or replace function public.enforce_max_active_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  active_count integer;
begin
  if new.status = 'active' then
    select count(*) into active_count
    from public.events
    where created_by = new.created_by
      and status = 'active'
      and id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid);

    if active_count >= 3 then
      raise exception 'Limit reached: an admin can organize at most 3 active events at a time. Archive or delete an existing event first.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_max_active_events on public.events;
create trigger trg_enforce_max_active_events
before insert or update on public.events
for each row execute function public.enforce_max_active_events();

-- 3. Per-round configuration and evaluation criteria
create table if not exists public.event_rounds (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  round_number integer not null check (round_number >= 1),
  name text not null default 'Round 1',
  scoring_mode text not null default 'points' check (scoring_mode in ('points', 'rubric')),
  criteria_status text not null default 'draft' check (criteria_status in ('draft', 'published')),
  rubric_title text not null default '',
  rubric_bands jsonb not null default '[
    {"id":"band-1","title":"Excellent","score":100,"sort_order":1},
    {"id":"band-2","title":"Good","score":75,"sort_order":2},
    {"id":"band-3","title":"Average","score":50,"sort_order":3},
    {"id":"band-4","title":"Below Average","score":25,"sort_order":4},
    {"id":"band-5","title":"Poor","score":0,"sort_order":5}
  ]'::jsonb,
  status text not null default 'upcoming' check (status in ('upcoming', 'active', 'completed')),
  judges_per_team integer not null default 1 check (judges_per_team >= 1),
  created_at timestamptz not null default now(),
  unique (event_id, round_number)
);

create table if not exists public.evaluation_criteria (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  round_number integer not null default 1 check (round_number >= 1),
  name text not null,
  max_score numeric(4,2) not null default 10 check (max_score > 0 and max_score <= 10),
  weight_percent numeric(5,2) not null default 20 check (weight_percent >= 0 and weight_percent <= 100),
  band_descriptions jsonb not null default '{}'::jsonb,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- Automatically seed rounds and 5 default criteria whenever a new event is created
create or replace function public.seed_default_criteria()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  n_rounds integer := greatest(1, coalesce(new.total_rounds, 1));
begin
  insert into public.event_rounds (event_id, round_number, name, scoring_mode, criteria_status, status)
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

drop trigger if exists trg_seed_default_criteria on public.events;
create trigger trg_seed_default_criteria
after insert on public.events
for each row execute function public.seed_default_criteria();

-- 4. Teams / Participants (uploaded per event)
create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  team_name text not null,
  project_title text not null,
  members text not null default '',
  email text not null default '',
  extra_details jsonb not null default '{}'::jsonb,
  max_qualified_round integer not null default 1 check (max_qualified_round >= 1),
  created_at timestamptz not null default now()
);

-- 5. Evaluators (separate evaluators per event)
create table if not exists public.evaluators (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  email text not null,
  organization text not null default '',
  panel_group text not null default '',
  specialty text not null default '',
  available_from time,
  available_to time,
  max_teams integer,
  meeting_link text not null default '',
  created_at timestamptz not null default now(),
  unique (event_id, user_id),
  unique (event_id, email)
);

-- 6. Judging Slots (links a team to an evaluator for an event round)
create table if not exists public.slots (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  round_number integer not null default 1 check (round_number >= 1),
  team_id uuid not null references public.teams(id) on delete cascade,
  evaluator_id uuid not null references public.evaluators(id) on delete cascade,
  slot_date date not null,
  start_time time not null,
  end_time time not null,
  meeting_link text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (event_id, round_number, team_id, evaluator_id)
);

-- 7. Evaluations (one evaluation sheet per slot)
create table if not exists public.evaluations (
  id uuid primary key default gen_random_uuid(),
  slot_id uuid not null unique references public.slots(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  round_number integer not null default 1 check (round_number >= 1),
  team_id uuid not null references public.teams(id) on delete cascade,
  evaluator_id uuid not null references public.evaluators(id) on delete cascade,
  feedback text not null default '',
  total_score numeric(6,2) not null default 0,
  is_submitted boolean not null default false,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- Keep updated_at fresh on every autosave
create or replace function public.touch_evaluation_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_touch_evaluation_updated_at on public.evaluations;
create trigger trg_touch_evaluation_updated_at
before update on public.evaluations
for each row execute function public.touch_evaluation_updated_at();

-- 8. Individual Criterion Scores (supports decimal scores and rubric weighted scores)
create table if not exists public.evaluation_scores (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references public.evaluations(id) on delete cascade,
  criterion_id uuid not null references public.evaluation_criteria(id) on delete cascade,
  score numeric(6,2) not null default 0 check (score >= 0 and score <= 1000),
  selected_band_id text,
  unique (evaluation_id, criterion_id)
);

-- Automatically recalculate evaluations.total_score when scores change
create or replace function public.recalculate_evaluation_total()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_eval_id uuid;
begin
  target_eval_id := coalesce(new.evaluation_id, old.evaluation_id);
  update public.evaluations
  set total_score = coalesce((
    select sum(score)
    from public.evaluation_scores
    where evaluation_id = target_eval_id
  ), 0),
  updated_at = now()
  where id = target_eval_id;
  return null;
end;
$$;

drop trigger if exists trg_recalculate_evaluation_total on public.evaluation_scores;
create trigger trg_recalculate_evaluation_total
after insert or update or delete on public.evaluation_scores
for each row execute function public.recalculate_evaluation_total();

-- Helpful indexes for fast dashboard queries
create index if not exists idx_criteria_event on public.evaluation_criteria(event_id, sort_order);
create index if not exists idx_teams_event on public.teams(event_id);
create index if not exists idx_evaluators_event on public.evaluators(event_id);
create index if not exists idx_evaluators_user on public.evaluators(user_id);
create index if not exists idx_slots_event on public.slots(event_id, evaluator_id, sort_order);
create index if not exists idx_slots_evaluator_round on public.slots(evaluator_id, round_number, slot_date, start_time);
create index if not exists idx_evaluations_event on public.evaluations(event_id);
create index if not exists idx_evaluations_evaluator on public.evaluations(evaluator_id);
create index if not exists idx_eval_scores_eval on public.evaluation_scores(evaluation_id);
create index if not exists idx_teams_event_qual on public.teams(event_id, max_qualified_round);
