-- ============================================================
-- HackEval Migration 04: Weighted Rubric Matrix Builder Mode
-- Run this once in Supabase -> SQL Editor -> New Query
-- ============================================================

-- 1. Add scoring_mode + rubric metadata to events
alter table public.events
  add column if not exists scoring_mode text not null default 'points'
    check (scoring_mode in ('points', 'rubric')),
  add column if not exists rubric_title text not null default '',
  add column if not exists rubric_status text not null default 'draft'
    check (rubric_status in ('draft', 'published')),
  add column if not exists rubric_bands jsonb not null default '[
    {"id":"band-1","title":"Excellent","score":100,"sort_order":1},
    {"id":"band-2","title":"Good","score":75,"sort_order":2},
    {"id":"band-3","title":"Average","score":50,"sort_order":3},
    {"id":"band-4","title":"Below Average","score":25,"sort_order":4},
    {"id":"band-5","title":"Poor","score":0,"sort_order":5}
  ]'::jsonb;

-- 2. Add weight_percent and per-band descriptions to evaluation_criteria
alter table public.evaluation_criteria
  add column if not exists weight_percent numeric(5,2) not null default 20
    check (weight_percent >= 0 and weight_percent <= 100),
  add column if not exists band_descriptions jsonb not null default '{}'::jsonb;

-- 3. Allow larger weighted scores (e.g. up to 1000) and store selected rubric band id
alter table public.evaluation_scores
  drop constraint if exists evaluation_scores_score_check;

alter table public.evaluation_scores
  alter column score type numeric(6,2),
  add column if not exists selected_band_id text;

alter table public.evaluation_scores
  add constraint evaluation_scores_score_check check (score >= 0 and score <= 1000);

NOTIFY pgrst, 'reload schema';
