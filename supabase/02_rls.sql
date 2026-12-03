-- ============================================================
-- HackEval Step 2B: Grants & Row-Level Security (RLS) Policies
-- Run this right after 01_schema.sql in Supabase -> SQL Editor
-- ============================================================

-- Ensure API roles can access public tables (RLS policies below still enforce row isolation)
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to authenticated, service_role;
grant all on all sequences in schema public to authenticated, service_role;

-- Helper: checks if the logged-in user is in admin_users
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_users where user_id = auth.uid()
  );
$$;

grant execute on function public.is_admin() to authenticated, service_role;

-- Enable RLS on all tables
alter table public.admin_users enable row level security;
alter table public.events enable row level security;
alter table public.event_rounds enable row level security;
alter table public.evaluation_criteria enable row level security;
alter table public.teams enable row level security;
alter table public.evaluators enable row level security;
alter table public.slots enable row level security;
alter table public.evaluations enable row level security;
alter table public.evaluation_scores enable row level security;

-- 1. admin_users: users can only read their own admin record
drop policy if exists "Read own admin record" on public.admin_users;
create policy "Read own admin record"
on public.admin_users for select
to authenticated
using (user_id = auth.uid());

-- 2. events: admins have full control; evaluators can read only events they belong to
drop policy if exists "Admins manage all events" on public.events;
create policy "Admins manage all events"
on public.events for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "Evaluators read assigned events" on public.events;
create policy "Evaluators read assigned events"
on public.events for select
to authenticated
using (
  exists (
    select 1 from public.evaluators e
    where e.event_id = events.id and e.user_id = auth.uid()
  )
);

-- 2b. event_rounds: admins manage all; evaluators read rounds for their event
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

-- 3. evaluation_criteria: admins manage all; evaluators read criteria for their event
drop policy if exists "Admins manage criteria" on public.evaluation_criteria;
create policy "Admins manage criteria"
on public.evaluation_criteria for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "Evaluators read event criteria" on public.evaluation_criteria;
create policy "Evaluators read event criteria"
on public.evaluation_criteria for select
to authenticated
using (
  exists (
    select 1 from public.evaluators e
    where e.event_id = evaluation_criteria.event_id and e.user_id = auth.uid()
  )
);

-- 4. evaluators: admins manage all; evaluators can ONLY read their own evaluator row
drop policy if exists "Admins manage evaluators" on public.evaluators;
create policy "Admins manage evaluators"
on public.evaluators for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "Evaluators read own profile" on public.evaluators;
create policy "Evaluators read own profile"
on public.evaluators for select
to authenticated
using (user_id = auth.uid());

-- 5. slots: admins manage all; evaluators ONLY see slots assigned to them
drop policy if exists "Admins manage slots" on public.slots;
create policy "Admins manage slots"
on public.slots for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "Evaluators read own slots" on public.slots;
create policy "Evaluators read own slots"
on public.slots for select
to authenticated
using (
  exists (
    select 1 from public.evaluators e
    where e.id = slots.evaluator_id and e.user_id = auth.uid()
  )
);

-- 6. teams: admins manage all; evaluators ONLY see teams in their own slots
drop policy if exists "Admins manage teams" on public.teams;
create policy "Admins manage teams"
on public.teams for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "Evaluators read own slotted teams" on public.teams;
create policy "Evaluators read own slotted teams"
on public.teams for select
to authenticated
using (
  exists (
    select 1
    from public.slots s
    join public.evaluators e on e.id = s.evaluator_id
    where s.team_id = teams.id and e.user_id = auth.uid()
  )
);

-- 7. evaluations: admins read/manage all; evaluators manage ONLY their own evaluations
drop policy if exists "Admins manage evaluations" on public.evaluations;
create policy "Admins manage evaluations"
on public.evaluations for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "Evaluators read own evaluations" on public.evaluations;
create policy "Evaluators read own evaluations"
on public.evaluations for select
to authenticated
using (
  exists (
    select 1 from public.evaluators e
    where e.id = evaluations.evaluator_id and e.user_id = auth.uid()
  )
);

drop policy if exists "Evaluators insert own evaluations" on public.evaluations;
create policy "Evaluators insert own evaluations"
on public.evaluations for insert
to authenticated
with check (
  exists (
    select 1
    from public.slots s
    join public.evaluators e on e.id = s.evaluator_id
    where s.id = evaluations.slot_id
      and s.evaluator_id = evaluations.evaluator_id
      and s.team_id = evaluations.team_id
      and s.event_id = evaluations.event_id
      and e.user_id = auth.uid()
  )
);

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

-- 8. evaluation_scores: admins read/manage all; evaluators manage ONLY scores on their own evaluations
drop policy if exists "Admins manage evaluation scores" on public.evaluation_scores;
create policy "Admins manage evaluation scores"
on public.evaluation_scores for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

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
