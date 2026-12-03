"use client";

import { useState } from "react";
import { CheckCircle2, Grid3x3, SlidersHorizontal } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ErrorBanner, SuccessBanner } from "@/components/ui/StatusBanner";
import { CriteriaEditor } from "@/components/admin/CriteriaEditor";
import { RubricBuilder } from "@/components/admin/RubricBuilder";
import type { ScoringMode } from "@/types/database";

/**
 * Lets the Admin pick between Simple Points (0-10) and Weighted Rubric Matrix mode for an event.
 */
export function CriteriaModeManager({
  eventId,
  initialMode,
}: {
  eventId: string;
  initialMode: ScoringMode;
}) {
  const [mode, setMode] = useState<ScoringMode>(initialMode);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSelectMode = async (nextMode: ScoringMode) => {
    if (nextMode === mode) return;
    setSwitching(true);
    setError(null);
    setSuccess(null);

    const supabase = createClient();
    const { error: updErr } = await supabase
      .from("events")
      .update({ scoring_mode: nextMode })
      .eq("id", eventId);

    if (updErr) {
      setError(updErr.message);
    } else {
      setMode(nextMode);
      setSuccess(
        nextMode === "rubric"
          ? "Switched to Rubric Matrix Mode. Build and Publish your rubric below."
          : "Switched to Simple Points (0–10) Mode."
      );
    }
    setSwitching(false);
  };

  return (
    <div className="space-y-6">
      {/* Mode Selector */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Select Evaluation Mode for This Event
        </h2>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={switching}
            onClick={() => handleSelectMode("points")}
            className={`flex items-start gap-3 rounded-xl border-2 p-4 text-left transition ${
              mode === "points"
                ? "border-indigo-600 bg-indigo-50/70 dark:border-indigo-500 dark:bg-indigo-950/30"
                : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950"
            }`}
          >
            <SlidersHorizontal
              className={`mt-0.5 h-5 w-5 shrink-0 ${
                mode === "points"
                  ? "text-indigo-600 dark:text-indigo-400"
                  : "text-slate-400"
              }`}
            />
            <div className="flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  Simple Points (0–10 Scale)
                </span>
                {mode === "points" && (
                  <CheckCircle2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                )}
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Evaluators score each criterion from 0 to 10 (supports decimals like
                7.5).
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={switching}
            onClick={() => handleSelectMode("rubric")}
            className={`flex items-start gap-3 rounded-xl border-2 p-4 text-left transition ${
              mode === "rubric"
                ? "border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/30"
                : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950"
            }`}
          >
            <Grid3x3
              className={`mt-0.5 h-5 w-5 shrink-0 ${
                mode === "rubric"
                  ? "text-blue-600 dark:text-blue-400"
                  : "text-slate-400"
              }`}
            />
            <div className="flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  Rubric Matrix (Weighted Bands)
                </span>
                {mode === "rubric" && (
                  <CheckCircle2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                )}
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Define Weight %, Rating Bands (e.g. 100, 75, 50, 25, 0), and detailed
                level descriptions.
              </p>
            </div>
          </button>
        </div>
      </section>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {mode === "points" ? (
        <CriteriaEditor eventId={eventId} />
      ) : (
        <RubricBuilder eventId={eventId} />
      )}
    </div>
  );
}
