"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Save, Send, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  ErrorBanner,
  LoadingSpinner,
  SuccessBanner,
} from "@/components/ui/StatusBanner";
import type { EvaluationCriterion, RubricStatus } from "@/types/database";

/**
 * Simple Points (0-10) Criteria Editor per round, with Draft/Published status and Publish button.
 */
export function CriteriaEditor({
  eventId,
  roundNumber = 1,
  initialStatus = "draft",
  activeSavedMode = "points",
  roundEvalCount = 0,
  initialCriteria,
  onCriteriaChange,
  onPublished,
}: {
  eventId: string;
  roundNumber?: number;
  initialStatus?: RubricStatus;
  activeSavedMode?: "points" | "rubric";
  roundEvalCount?: number;
  initialCriteria?: EvaluationCriterion[];
  onCriteriaChange?: (next: EvaluationCriterion[]) => void;
  onPublished?: () => void;
}) {
  const isPointsPublished =
    initialStatus === "published" && activeSavedMode === "points";
  const [criteria, setCriteria] = useState<EvaluationCriterion[]>(
    initialCriteria ?? []
  );
  const [criteriaStatus, setCriteriaStatus] = useState<RubricStatus>(
    isPointsPublished ? "published" : "draft"
  );
  const [loading, setLoading] = useState(initialCriteria === undefined);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [newName, setNewName] = useState("");
  const [newMaxScore, setNewMaxScore] = useState(10);

  useEffect(() => {
    if (initialCriteria !== undefined) return;
    let active = true;
    const supabase = createClient();
    supabase
      .from("evaluation_criteria")
      .select("*")
      .eq("event_id", eventId)
      .eq("round_number", roundNumber)
      .order("sort_order", { ascending: true })
      .then(({ data, error: fetchErr }) => {
        if (!active) return;
        if (fetchErr) {
          setError(fetchErr.message);
        } else {
          setCriteria((data ?? []) as EvaluationCriterion[]);
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [eventId, initialCriteria, roundNumber]);

  const handleAddCriterion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setAdding(true);
    setError(null);
    setSuccess(null);

    const maxOrder = criteria.reduce((m, c) => Math.max(m, c.sort_order), 0);
    const clampedMax = Math.min(10, Math.max(1, Number(newMaxScore) || 10));

    const supabase = createClient();
    const { data: inserted, error: insertErr } = await supabase
      .from("evaluation_criteria")
      .insert({
        event_id: eventId,
        round_number: roundNumber,
        name: newName.trim(),
        max_score: clampedMax,
        sort_order: maxOrder + 1,
      })
      .select("*")
      .single();

    if (insertErr || !inserted) {
      setError(insertErr?.message ?? "Could not add criterion.");
    } else {
      const nextList = [...criteria, inserted as EvaluationCriterion];
      setCriteria(nextList);
      onCriteriaChange?.(nextList);
      setNewName("");
      setNewMaxScore(10);
      setSuccess("Criterion added! Click Publish Criteria when ready.");
    }
    setAdding(false);
  };

  const handleUpdateCriterion = async (item: EvaluationCriterion) => {
    setSavingId(item.id);
    setError(null);
    setSuccess(null);

    const supabase = createClient();
    const cleanMax = Math.min(10, Math.max(1, Number(item.max_score) || 10));
    const { error: updateErr } = await supabase
      .from("evaluation_criteria")
      .update({
        name: item.name.trim(),
        max_score: cleanMax,
      })
      .eq("id", item.id);

    if (updateErr) {
      setError(updateErr.message);
    } else {
      onCriteriaChange?.(
        criteria.map((c) =>
          c.id === item.id ? { ...c, name: item.name.trim(), max_score: cleanMax } : c
        )
      );
      setSuccess(`Saved "${item.name}".`);
    }
    setSavingId(null);
  };

  const handleDeleteCriterion = async (item: EvaluationCriterion) => {
    if (criteria.length <= 1) {
      setError("Each round must keep at least 1 scoring criterion.");
      return;
    }
    const ok = window.confirm(
      `Remove criterion "${item.name}" from Round ${roundNumber}? Any scores recorded for this criterion will also be removed.`
    );
    if (!ok) return;

    setError(null);
    const supabase = createClient();
    const { error: delErr } = await supabase
      .from("evaluation_criteria")
      .delete()
      .eq("id", item.id);

    if (delErr) {
      setError(delErr.message);
    } else {
      const nextList = criteria.filter((c) => c.id !== item.id);
      setCriteria(nextList);
      onCriteriaChange?.(nextList);
      setSuccess(`Removed "${item.name}".`);
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= criteria.length) return;

    const copy = [...criteria];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);

    const updated = copy.map((c, idx) => ({ ...c, sort_order: idx + 1 }));
    setCriteria(updated);
    onCriteriaChange?.(updated);

    const supabase = createClient();
    await Promise.all(
      updated.map((c) =>
        supabase
          .from("evaluation_criteria")
          .update({ sort_order: c.sort_order })
          .eq("id", c.id)
      )
    );
  };

  const handlePublish = async () => {
    if (criteria.some((c) => !c.name.trim())) {
      setError("Every criterion must have a name before publishing.");
      return;
    }

    if (roundEvalCount > 0 && activeSavedMode !== "points") {
      const proceed = window.confirm(
        `Round ${roundNumber} already has ${roundEvalCount} evaluation(s) recorded under Rubric mode. Publishing Simple Points mid-round can affect existing scores. Publish anyway?`
      );
      if (!proceed) return;
    }

    setPublishing(true);
    setError(null);
    setSuccess(null);

    try {
      const supabase = createClient();

      // Save all edited rows first
      await Promise.all(
        criteria.map((c) =>
          supabase
            .from("evaluation_criteria")
            .update({
              name: c.name.trim(),
              max_score: Math.min(10, Math.max(1, Number(c.max_score) || 10)),
            })
            .eq("id", c.id)
        )
      );

      const { error: roundErr } = await supabase
        .from("event_rounds")
        .update({
          scoring_mode: "points",
          criteria_status: "published",
        })
        .eq("event_id", eventId)
        .eq("round_number", roundNumber);

      if (roundErr) throw new Error(roundErr.message);

      if (roundNumber === 1) {
        await supabase
          .from("events")
          .update({ scoring_mode: "points" })
          .eq("id", eventId);
      }

      setCriteriaStatus("published");
      setSuccess(
        `Round ${roundNumber} Points Criteria published! Evaluators in Round ${roundNumber} will use this 0–10 scoring sheet.`
      );
      onPublished?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not publish criteria.");
    } finally {
      setPublishing(false);
    }
  };

  const totalPossible = criteria.reduce((sum, c) => sum + Number(c.max_score), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              Simple Points Criteria — Round {roundNumber}
            </h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                criteriaStatus === "published"
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300"
                  : "bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300"
              }`}
            >
              {criteriaStatus === "published" ? "Published" : "Draft"}
            </span>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Customize the 0–10 decimal scoring sheet for Round {roundNumber}, then click{" "}
            <strong>Publish</strong>.
          </p>
        </div>
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300">
          Total Max Points: {totalPossible.toFixed(1)}
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {/* Add New Criterion */}
      <form
        onSubmit={handleAddCriterion}
        className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-[1fr_140px_auto] dark:border-slate-800 dark:bg-slate-900"
      >
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
            New Criterion Name
          </label>
          <input
            type="text"
            required
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="e.g. Business Feasibility"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
            Max (1–10)
          </label>
          <input
            type="number"
            min={1}
            max={10}
            step={0.5}
            value={newMaxScore}
            onChange={(e) => setNewMaxScore(Number(e.target.value))}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        </div>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={adding}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {adding ? "Adding..." : "Add"}
          </button>
        </div>
      </form>

      {/* Existing Criteria List */}
      {loading ? (
        <LoadingSpinner label="Loading criteria..." />
      ) : (
        <div className="space-y-3">
          {criteria.map((item, idx) => (
            <div
              key={item.id}
              className="grid items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-[auto_1fr_120px_auto] dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleMove(idx, -1)}
                  disabled={idx === 0}
                  aria-label="Move up"
                  className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleMove(idx, 1)}
                  disabled={idx === criteria.length - 1}
                  aria-label="Move down"
                  className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
              </div>

              <input
                type="text"
                value={item.name}
                onChange={(e) =>
                  setCriteria((prev) =>
                    prev.map((c) =>
                      c.id === item.id ? { ...c, name: e.target.value } : c
                    )
                  )
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />

              <input
                type="number"
                min={1}
                max={10}
                step={0.5}
                value={item.max_score}
                onChange={(e) =>
                  setCriteria((prev) =>
                    prev.map((c) =>
                      c.id === item.id
                        ? { ...c, max_score: Number(e.target.value) }
                        : c
                    )
                  )
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleUpdateCriterion(item)}
                  disabled={savingId === item.id}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-700"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingId === item.id ? "Saving..." : "Save"}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteCriterion(item)}
                  aria-label={`Delete ${item.name}`}
                  className="rounded-xl border border-red-200 p-2 text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Bottom-Left Publish Button */}
      <div className="flex items-center gap-3 pt-2">
        <button
          type="button"
          disabled={publishing || criteria.length === 0}
          onClick={handlePublish}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
          {publishing ? "Publishing..." : `Publish Round ${roundNumber} Criteria`}
        </button>
      </div>
    </div>
  );
}
