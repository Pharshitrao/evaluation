-- =============================================================
-- HackEval Migration: Online (Google Meet) vs Offline Evaluation Mode
-- Run this in Supabase SQL Editor -> New query -> Run
-- =============================================================

alter table public.events
  add column if not exists evaluation_mode text not null default 'offline';

alter table public.events
  drop constraint if exists events_evaluation_mode_check;

alter table public.events
  add constraint events_evaluation_mode_check
  check (evaluation_mode in ('offline', 'online'));

alter table public.slots
  add column if not exists meeting_link text not null default '';
