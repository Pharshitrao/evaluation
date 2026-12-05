-- ============================================================
-- HackEval Migration 08: Multi-Judge Panel Slots & Evaluator Scheduling Preferences
-- Run this once in Supabase -> SQL Editor -> New Query
-- ============================================================

-- 1. Allow optional multi-judge panels (1, 2, 3+ judges per team per round)
alter table public.event_rounds
  add column if not exists judges_per_team integer not null default 1
    check (judges_per_team >= 1);

alter table public.slots
  drop constraint if exists slots_event_id_team_id_key;

alter table public.slots
  drop constraint if exists slots_event_round_team_key;

alter table public.slots
  drop constraint if exists slots_event_round_team_evaluator_key;

alter table public.slots
  add constraint slots_event_round_team_evaluator_key
    unique (event_id, round_number, team_id, evaluator_id);

-- 2. Optional scheduling metadata per evaluator (availability window, max teams, track/domain specialty)
alter table public.evaluators
  add column if not exists specialty text not null default '',
  add column if not exists available_from time,
  add column if not exists available_to time,
  add column if not exists max_teams integer;

NOTIFY pgrst, 'reload schema';
