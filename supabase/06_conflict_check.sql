-- ============================================================
-- HackEval Migration 06: Organization / College Conflict Check
-- Run this once in Supabase -> SQL Editor -> New Query
-- ============================================================

-- 1. Save which Participant Teams column Admin wants to compare with Evaluators
alter table public.events
  add column if not exists conflict_field_key text not null default '';

-- 2. Save Evaluator's College / Organizer / Organization name
alter table public.evaluators
  add column if not exists organization text not null default '';

NOTIFY pgrst, 'reload schema';
