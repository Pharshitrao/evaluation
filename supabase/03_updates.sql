-- ============================================================
-- HackEval Migration 03: Extra Team Excel Details + Lock Submitted Marks
-- Run this once in Supabase -> SQL Editor -> New Query
-- ============================================================

-- 1. Store all extra columns from uploaded Excel / CSV sheets
alter table public.teams
  add column if not exists extra_details jsonb not null default '{}'::jsonb;

-- 2. Prevent evaluators from editing evaluations after submission (Admin can still edit)
drop policy if exists "Evaluators update own evaluations" on public.evaluations;
create policy "Evaluators update own evaluations"
on public.evaluations for update
to authenticated
using (
  is_submitted = false
  and exists (
    select 1 from public.evaluators e
    where e.id = evaluations.evaluator_id and e.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.evaluators e
    where e.id = evaluations.evaluator_id and e.user_id = auth.uid()
  )
);

-- 3. Prevent evaluators from editing scores once evaluation is submitted
drop policy if exists "Evaluators manage own evaluation scores" on public.evaluation_scores;
create policy "Evaluators manage own evaluation scores"
on public.evaluation_scores for all
to authenticated
using (
  exists (
    select 1
    from public.evaluations ev
    join public.evaluators e on e.id = ev.evaluator_id
    where ev.id = evaluation_scores.evaluation_id
      and ev.is_submitted = false
      and e.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1
    from public.evaluations ev
    join public.evaluators e on e.id = ev.evaluator_id
    where ev.id = evaluation_scores.evaluation_id
      and ev.is_submitted = false
      and e.user_id = auth.uid()
  )
);

NOTIFY pgrst, 'reload schema';
