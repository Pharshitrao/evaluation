import Link from "next/link";
import { notFound } from "next/navigation";
import {
  CalendarClock,
  ListChecks,
  Trophy,
  UserCheck,
  Users,
} from "lucide-react";
import { requireAdmin } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { ensureRoundsAndCriteria } from "@/lib/rounds/ensureRounds";
import { EventSubNav } from "@/components/admin/EventSubNav";
import {
  EventRoundControl,
  type RoundStats,
} from "@/components/admin/EventRoundControl";
import type { EventRound } from "@/types/database";

export default async function AdminEventOverviewPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  await requireAdmin();
  const { eventId } = await params;
  const supabase = await createClient();

  const [eventRes, roundsRes, criteriaRes, teamsRes, evaluatorsRes, slotsRes, evalsRes] =
    await Promise.all([
      supabase.from("events").select("*").eq("id", eventId).maybeSingle(),
      supabase
        .from("event_rounds")
        .select("*")
        .eq("event_id", eventId)
        .order("round_number", { ascending: true }),
      supabase
        .from("evaluation_criteria")
        .select("round_number")
        .eq("event_id", eventId),
      supabase
        .from("teams")
        .select("id, max_qualified_round")
        .eq("event_id", eventId),
      supabase
        .from("evaluators")
        .select("*", { count: "exact", head: true })
        .eq("event_id", eventId),
      supabase
        .from("slots")
        .select("id, round_number")
        .eq("event_id", eventId),
      supabase
        .from("evaluations")
        .select("*", { count: "exact", head: true })
        .eq("event_id", eventId),
    ]);

  const event = eventRes.data;
  if (!event) notFound();

  const totalRounds = Math.max(1, event.total_rounds ?? 1);
  const currentRound = Math.max(1, event.current_round ?? 1);
  const criteriaRows = criteriaRes.data ?? [];

  const initialRounds = await ensureRoundsAndCriteria(
    supabase,
    eventId,
    totalRounds,
    currentRound,
    {
      rounds: (roundsRes.data ?? []) as EventRound[],
      criteriaRounds: criteriaRows.map((c) => c.round_number ?? 1),
    }
  );

  const teams = teamsRes.data ?? [];
  const slots = slotsRes.data ?? [];
  const initialStatsByRound: Record<number, RoundStats> = {};
  for (let r = 1; r <= totalRounds; r += 1) {
    initialStatsByRound[r] = {
      qualifiedTeams: teams.filter((t) => (t.max_qualified_round ?? 1) >= r).length,
      slotsCount: slots.filter((s) => (s.round_number ?? 1) === r).length,
    };
  }

  const cards = [
    {
      title: "1. Scoring Criteria",
      count: `${criteriaRows.length} criteria`,
      description: "Choose Simple Points (0–10) or Rubric Matrix per round and Publish.",
      href: `/admin/events/${eventId}/criteria`,
      icon: ListChecks,
      cta: "Edit & Publish Criteria",
    },
    {
      title: "2. Participant Teams",
      count: `${teams.length} teams`,
      description: "Upload CSV or Excel file with team details.",
      href: `/admin/events/${eventId}/participants`,
      icon: Users,
      cta: "Upload / Manage Teams",
    },
    {
      title: "3. Event Evaluators",
      count: `${evaluatorsRes.count ?? 0} evaluators`,
      description: "Create evaluator logins and online meeting links.",
      href: `/admin/events/${eventId}/evaluators`,
      icon: UserCheck,
      cta: "Manage Evaluators",
    },
    {
      title: "4. Time Slots",
      count: `${slots.length} slots assigned`,
      description: "Auto-divide teams evenly, review, edit & confirm slots.",
      href: `/admin/events/${eventId}/schedule`,
      icon: CalendarClock,
      cta: "Configure Schedule",
    },
    {
      title: "5. Results & Leaderboard",
      count: `${evalsRes.count ?? 0} evaluations`,
      description: "View live scores, voice feedback, rankings & export CSV.",
      href: `/admin/events/${eventId}/results`,
      icon: Trophy,
      cta: "View Results",
    },
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <EventSubNav eventId={eventId} eventName={event.name} />

      <EventRoundControl
        eventId={eventId}
        initialTotalRounds={totalRounds}
        initialCurrentRound={currentRound}
        initialRounds={initialRounds}
        initialStatsByRound={initialStatsByRound}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.href}
              href={card.href}
              prefetch={true}
              className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-400 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {card.count}
                  </span>
                </div>
                <h2 className="mt-4 text-base font-bold text-slate-900 dark:text-white">
                  {card.title}
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {card.description}
                </p>
              </div>
              <span className="mt-5 text-xs font-semibold text-indigo-600 group-hover:underline dark:text-indigo-400">
                {card.cta} →
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
