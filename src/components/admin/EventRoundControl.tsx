"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Layers, Play, Plus, Trophy } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ensureRoundsAndCriteria } from "@/lib/rounds/ensureRounds";
import {
  ErrorBanner,
  LoadingSpinner,
  SuccessBanner,
} from "@/components/ui/StatusBanner";
import type { EventRound } from "@/types/database";

export interface RoundStats {
  qualifiedTeams: number;
  slotsCount: number;
}

/**
 * Self-managed Event Rounds control: allows configuring any number of rounds (>= 1) and activating rounds.
 */
export function EventRoundControl({
  eventId,
  initialTotalRounds,
  initialCurrentRound,
  initialRounds,
  initialStatsByRound,
}: {
  eventId: string;
  initialTotalRounds: number;
  initialCurrentRound: number;
  initialRounds?: EventRound[];
  initialStatsByRound?: Record<number, RoundStats>;
}) {
  const [totalRounds, setTotalRounds] = useState(initialTotalRounds);
  const [draftTotalInput, setDraftTotalInput] = useState(initialTotalRounds);
  const [currentRound, setCurrentRound] = useState(initialCurrentRound);
  const [rounds, setRounds] = useState<EventRound[]>(initialRounds ?? []);
  const [statsByRound, setStatsByRound] = useState<Record<number, RoundStats>>(
    initialStatsByRound ?? {}
  );
  const [loading, setLoading] = useState(initialRounds === undefined);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadRounds = useCallback(
    async (countToEnsure: number, activeRound: number) => {
      const supabase = createClient();
      const [ensured, teamsRes, slotsRes] = await Promise.all([
        ensureRoundsAndCriteria(supabase, eventId, countToEnsure, activeRound),
        supabase
          .from("teams")
          .select("id, max_qualified_round")
          .eq("event_id", eventId),
        supabase
          .from("slots")
          .select("id, round_number")
          .eq("event_id", eventId),
      ]);

      const teams = teamsRes.data ?? [];
      const slots = slotsRes.data ?? [];
      const nextStats: Record<number, RoundStats> = {};

      for (let r = 1; r <= countToEnsure; r += 1) {
        nextStats[r] = {
          qualifiedTeams: teams.filter(
            (t) => (t.max_qualified_round ?? 1) >= r
          ).length,
          slotsCount: slots.filter((s) => (s.round_number ?? 1) === r).length,
        };
      }

      setRounds(ensured);
      setStatsByRound(nextStats);
      setLoading(false);
    },
    [eventId]
  );

  useEffect(() => {
    if (initialRounds !== undefined) return;
    const timer = setTimeout(() => {
      loadRounds(initialTotalRounds, initialCurrentRound);
    }, 0);
    return () => clearTimeout(timer);
  }, [initialCurrentRound, initialRounds, initialTotalRounds, loadRounds]);

  const handleChangeTotalRounds = async (nextTotal: number) => {
    const safeTotal = Math.max(1, Math.floor(Number(nextTotal) || 1));
    if (safeTotal === totalRounds && rounds.length >= safeTotal) return;

    setUpdating(true);
    setError(null);
    setSuccess(null);

    const safeCurrent = Math.min(currentRound, safeTotal);

    const supabase = createClient();
    const { error: updErr } = await supabase
      .from("events")
      .update({
        total_rounds: safeTotal,
        current_round: safeCurrent,
      })
      .eq("id", eventId);

    if (updErr) {
      setError(
        updErr.message.includes("check")
          ? `${updErr.message} (Run supabase/07_unlimited_rounds.sql in Supabase SQL Editor to allow more than 3 rounds.)`
          : updErr.message
      );
    } else {
      if (safeCurrent !== currentRound) {
        await Promise.all(
          rounds.map((r) =>
            supabase
              .from("event_rounds")
              .update({
                status:
                  r.round_number < safeCurrent
                    ? "completed"
                    : r.round_number === safeCurrent
                    ? "active"
                    : "upcoming",
              })
              .eq("id", r.id)
          )
        );
      }
      setTotalRounds(safeTotal);
      setDraftTotalInput(safeTotal);
      setCurrentRound(safeCurrent);
      await loadRounds(safeTotal, safeCurrent);
      setSuccess(
        `Updated event to ${safeTotal} ${safeTotal === 1 ? "Round" : "Rounds"}. Manage criteria, slots, and qualification for each round directly.`
      );
    }
    setUpdating(false);
  };

  const handleStartRound = async (targetRound: number) => {
    const targetRoundCfg = rounds.find((r) => r.round_number === targetRound);
    if (targetRoundCfg && targetRoundCfg.criteria_status !== "published") {
      const proceed = window.confirm(
        `Round ${targetRound} criteria is still a Draft. Start Round ${targetRound} anyway? (Tip: Publish criteria before starting so evaluators see the final sheet.)`
      );
      if (!proceed) return;
    }

    setUpdating(true);
    setError(null);
    setSuccess(null);

    const supabase = createClient();
    const { error: evErr } = await supabase
      .from("events")
      .update({ current_round: targetRound })
      .eq("id", eventId);

    if (evErr) {
      setError(evErr.message);
      setUpdating(false);
      return;
    }

    await Promise.all(
      rounds.map((r) =>
        supabase
          .from("event_rounds")
          .update({
            status:
              r.round_number < targetRound
                ? "completed"
                : r.round_number === targetRound
                ? "active"
                : "upcoming",
          })
          .eq("id", r.id)
      )
    );

    setCurrentRound(targetRound);
    await loadRounds(totalRounds, targetRound);
    setSuccess(
      `Round ${targetRound} is now Active! Evaluators can now see Round ${targetRound} slots.`
    );
    setUpdating(false);
  };

  if (loading) return <LoadingSpinner label="Loading round setup..." />;

  return (
    <section className="mb-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
            <Layers className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            Event Rounds (You Manage Rounds Yourself)
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Add <strong>any number of rounds</strong> and manage each round step-by-step:
            after a round ends, open <strong>Results</strong> to select qualified teams,
            configure &amp; publish <strong>Criteria</strong> for the next round, generate{" "}
            <strong>Schedule</strong> slots, and click <strong>Activate Round</strong> when
            ready.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleChangeTotalRounds(draftTotalInput);
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <label
            htmlFor="total-rounds-input"
            className="text-xs font-semibold uppercase text-slate-500"
          >
            Total Rounds:
          </label>
          <input
            id="total-rounds-input"
            type="number"
            min={1}
            step={1}
            disabled={updating}
            value={draftTotalInput}
            onChange={(e) =>
              setDraftTotalInput(Math.max(1, Math.floor(Number(e.target.value) || 1)))
            }
            className="w-20 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-center text-sm font-bold dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
          <button
            type="submit"
            disabled={updating || draftTotalInput === totalRounds}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Apply
          </button>
          <button
            type="button"
            disabled={updating}
            onClick={() => handleChangeTotalRounds(totalRounds + 1)}
            className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Round {totalRounds + 1}
          </button>
        </form>
      </div>

      <div className="mt-4 space-y-2">
        <ErrorBanner message={error} onDismiss={() => setError(null)} />
        <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-3">
        {rounds.map((r) => {
          const stats = statsByRound[r.round_number] ?? {
            qualifiedTeams: 0,
            slotsCount: 0,
          };
          const isCurrent = r.round_number === currentRound;

          return (
            <div
              key={r.id}
              className={`flex flex-col justify-between rounded-2xl border p-4 ${
                isCurrent
                  ? "border-indigo-500 bg-indigo-50/40 dark:border-indigo-500 dark:bg-indigo-950/20"
                  : "border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {r.name}
                  </h3>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      r.status === "active"
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                        : r.status === "completed"
                        ? "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        : "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                    }`}
                  >
                    {r.status === "active"
                      ? "Active"
                      : r.status === "completed"
                      ? "Completed"
                      : "Upcoming"}
                  </span>
                </div>

                <div className="mt-3 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                  <div className="flex justify-between">
                    <span>Criteria Method:</span>
                    <strong className="text-slate-900 dark:text-white">
                      {r.scoring_mode === "rubric" ? "Rubric Matrix" : "0–10 Points"}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Criteria Status:</span>
                    <span
                      className={`font-semibold ${
                        r.criteria_status === "published"
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      {r.criteria_status === "published" ? "Published" : "Draft"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Qualified Teams:</span>
                    <strong>{stats.qualifiedTeams}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Slots Assigned:</span>
                    <strong>{stats.slotsCount}</strong>
                  </div>
                </div>
              </div>

              <div className="mt-4 space-y-2 border-t border-slate-200/80 pt-3 dark:border-slate-800">
                <div className="grid grid-cols-3 gap-1.5 text-center text-[11px] font-semibold">
                  <Link
                    href={`/admin/events/${eventId}/criteria?round=${r.round_number}`}
                    className="rounded-lg border border-slate-200 bg-white py-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    Criteria
                  </Link>
                  <Link
                    href={`/admin/events/${eventId}/schedule?round=${r.round_number}`}
                    className="rounded-lg border border-slate-200 bg-white py-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    Schedule
                  </Link>
                  <Link
                    href={`/admin/events/${eventId}/results?round=${r.round_number}`}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white py-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <Trophy className="h-3 w-3" />
                    Results
                  </Link>
                </div>

                {isCurrent ? (
                  <div className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600/10 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Currently Active Round
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={updating}
                    onClick={() => handleStartRound(r.round_number)}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Activate Round {r.round_number}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
