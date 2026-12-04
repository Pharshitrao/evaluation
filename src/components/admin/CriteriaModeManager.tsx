"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Grid3x3, SlidersHorizontal } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ensureRoundsAndCriteria } from "@/lib/rounds/ensureRounds";
import {
  ErrorBanner,
  LoadingSpinner,
  SuccessBanner,
} from "@/components/ui/StatusBanner";
import { CriteriaEditor } from "@/components/admin/CriteriaEditor";
import { RubricBuilder } from "@/components/admin/RubricBuilder";
import type { EvaluationCriterion, EventRound, ScoringMode } from "@/types/database";

/**
 * Lets the Admin pick any Round (1..totalRounds), choose Simple Points vs Weighted Rubric Matrix, and Publish.
 */
export function CriteriaModeManager({
  eventId,
  initialRound = 1,
  totalRounds = 1,
  currentRound = 1,
  initialRounds,
  initialCriteriaByRound,
  initialEvalCountsByRound,
}: {
  eventId: string;
  initialRound?: number;
  totalRounds?: number;
  currentRound?: number;
  initialRounds?: EventRound[];
  initialCriteriaByRound?: Record<number, EvaluationCriterion[]>;
  initialEvalCountsByRound?: Record<number, number>;
}) {
  const hasPrefetched = Boolean(
    initialRounds && initialCriteriaByRound && initialEvalCountsByRound
  );

  const [selectedRound, setSelectedRound] = useState(initialRound);
  const [rounds, setRounds] = useState<EventRound[]>(initialRounds ?? []);
  const [criteriaByRound, setCriteriaByRound] = useState<
    Record<number, EvaluationCriterion[]>
  >(initialCriteriaByRound ?? {});
  const [evalCountsByRound, setEvalCountsByRound] = useState<Record<number, number>>(
    initialEvalCountsByRound ?? {}
  );
  const [modeOverrides, setModeOverrides] = useState<Record<number, ScoringMode>>({});
  const [loading, setLoading] = useState(!hasPrefetched);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const reloadAllRounds = useCallback(async () => {
    const supabase = createClient();
    const [ensured, critRes, evalsRes] = await Promise.all([
      ensureRoundsAndCriteria(supabase, eventId, totalRounds, currentRound),
      supabase
        .from("evaluation_criteria")
        .select("*")
        .eq("event_id", eventId)
        .order("sort_order", { ascending: true }),
      supabase
        .from("evaluations")
        .select("round_number")
        .eq("event_id", eventId),
    ]);

    const groupedCriteria: Record<number, EvaluationCriterion[]> = {};
    for (const row of (critRes.data ?? []) as EvaluationCriterion[]) {
      const rNum = row.round_number ?? 1;
      if (!groupedCriteria[rNum]) groupedCriteria[rNum] = [];
      groupedCriteria[rNum].push(row);
    }

    const countMap: Record<number, number> = {};
    for (const evRow of evalsRes.data ?? []) {
      const rNum = evRow.round_number ?? 1;
      countMap[rNum] = (countMap[rNum] ?? 0) + 1;
    }

    setRounds(ensured);
    setCriteriaByRound(groupedCriteria);
    setEvalCountsByRound(countMap);
    setLoading(false);
  }, [currentRound, eventId, totalRounds]);

  useEffect(() => {
    if (hasPrefetched) return;
    const timer = setTimeout(() => {
      reloadAllRounds();
    }, 0);
    return () => clearTimeout(timer);
  }, [hasPrefetched, reloadAllRounds]);

  const activeRoundCfg = rounds.find((r) => r.round_number === selectedRound);
  const savedMode: ScoringMode = activeRoundCfg?.scoring_mode ?? "points";
  const savedStatus = activeRoundCfg?.criteria_status ?? "draft";
  const viewingMode: ScoringMode = modeOverrides[selectedRound] ?? savedMode;
  const roundEvalCount = evalCountsByRound[selectedRound] ?? 0;

  const handleSelectMode = (nextMode: ScoringMode) => {
    setError(null);
    setSuccess(null);
    setModeOverrides((prev) => ({ ...prev, [selectedRound]: nextMode }));
  };

  const handlePublishedMode = async (publishedMode: ScoringMode) => {
    setModeOverrides((prev) => ({ ...prev, [selectedRound]: publishedMode }));
    await reloadAllRounds();
  };

  if (loading) return <LoadingSpinner label="Loading round criteria..." />;

  return (
    <div className="space-y-6">
      {/* Round Selector Tabs (supports any number of rounds) */}
      {totalRounds > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          {rounds.map((r) => {
            const active = r.round_number === selectedRound;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  setError(null);
                  setSuccess(null);
                  setSelectedRound(r.round_number);
                }}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
                  active
                    ? "bg-slate-900 text-white shadow-sm dark:bg-indigo-600"
                    : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                }`}
              >
                <span>Round {r.round_number}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] ${
                    r.criteria_status === "published"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-amber-500/20 text-amber-500"
                  }`}
                >
                  {r.criteria_status === "published" ? "Published" : "Draft"}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Mode Selector */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Select Evaluation Mode for Round {selectedRound}
          </h2>
          {roundEvalCount > 0 ? (
            <span className="rounded-full bg-amber-100 px-3 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              {roundEvalCount} evaluation(s) already recorded in Round {selectedRound}
            </span>
          ) : (
            <span className="rounded-full bg-emerald-50 px-3 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              Round not started — free to change method
            </span>
          )}
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => handleSelectMode("points")}
            className={`flex items-start gap-3 rounded-xl border-2 p-4 text-left transition ${
              viewingMode === "points"
                ? "border-indigo-600 bg-indigo-50/70 dark:border-indigo-500 dark:bg-indigo-950/30"
                : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950"
            }`}
          >
            <SlidersHorizontal
              className={`mt-0.5 h-5 w-5 shrink-0 ${
                viewingMode === "points"
                  ? "text-indigo-600 dark:text-indigo-400"
                  : "text-slate-400"
              }`}
            />
            <div className="flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  Simple Points (0–10 Scale)
                </span>
                <div className="flex items-center gap-1.5">
                  {savedMode === "points" && savedStatus === "published" && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      Published
                    </span>
                  )}
                  {viewingMode === "points" && (
                    <CheckCircle2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  )}
                </div>
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Evaluators score each criterion from 0 to 10 (supports decimals like
                7.5). Click <strong>Publish</strong> below to activate for evaluators.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleSelectMode("rubric")}
            className={`flex items-start gap-3 rounded-xl border-2 p-4 text-left transition ${
              viewingMode === "rubric"
                ? "border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/30"
                : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950"
            }`}
          >
            <Grid3x3
              className={`mt-0.5 h-5 w-5 shrink-0 ${
                viewingMode === "rubric"
                  ? "text-blue-600 dark:text-blue-400"
                  : "text-slate-400"
              }`}
            />
            <div className="flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  Rubric Matrix (Weighted Bands)
                </span>
                <div className="flex items-center gap-1.5">
                  {savedMode === "rubric" && savedStatus === "published" && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      Published
                    </span>
                  )}
                  {viewingMode === "rubric" && (
                    <CheckCircle2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  )}
                </div>
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Define Weight %, Rating Bands (e.g. 100, 75, 50, 25, 0), and detailed
                level descriptions. Click <strong>Publish</strong> below to activate.
              </p>
            </div>
          </button>
        </div>
      </section>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {viewingMode === "points" ? (
        <CriteriaEditor
          key={`points-${selectedRound}`}
          eventId={eventId}
          roundNumber={selectedRound}
          initialStatus={savedStatus}
          activeSavedMode={savedMode}
          roundEvalCount={roundEvalCount}
          initialCriteria={criteriaByRound[selectedRound]}
          onCriteriaChange={(next) =>
            setCriteriaByRound((prev) => ({ ...prev, [selectedRound]: next }))
          }
          onPublished={() => handlePublishedMode("points")}
        />
      ) : (
        <RubricBuilder
          key={`rubric-${selectedRound}`}
          eventId={eventId}
          roundNumber={selectedRound}
          activeSavedMode={savedMode}
          roundEvalCount={roundEvalCount}
          initialRoundCfg={activeRoundCfg}
          initialCriteria={criteriaByRound[selectedRound]}
          onPublishedOrSaved={() => handlePublishedMode("rubric")}
        />
      )}
    </div>
  );
}
