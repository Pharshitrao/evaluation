-- =============================================================
-- HackEval Migration: Evaluator Panel Groups & Multi-Judge Support
-- Run this in Supabase SQL Editor -> New query -> Run
-- (Safe to run even if 08_advanced_scheduling.sql was skipped)
-- =============================================================

alter table public.evaluators
  add column if not exists panel_group text not null default '';

alter table public.evaluators
  add column if not exists specialty text not null default '',
  add column if not exists available_from time,
  add column if not exists available_to time,
  add column if not exists max_teams integer;

alter table public.event_rounds
  add column if not exists judges_per_team integer not null default 1;

alter table public.slots
  drop constraint if exists slots_event_id_team_id_key,
  drop constraint if exists slots_event_round_team_key;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'slots_event_round_team_evaluator_key'
  ) then
    alter table public.slots
      add constraint slots_event_round_team_evaluator_key
      unique (event_id, round_number, team_id, evaluator_id);
  end if;
end $$;
