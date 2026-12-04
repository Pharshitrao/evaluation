"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PlusCircle, Save, Send, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  ErrorBanner,
  LoadingSpinner,
  SuccessBanner,
} from "@/components/ui/StatusBanner";
import type {
  EvaluationCriterion,
  EventRound,
  RubricBand,
  RubricStatus,
} from "@/types/database";

const DEFAULT_BANDS: RubricBand[] = [
  { id: "band-1", title: "Excellent", score: 100, sort_order: 1 },
  { id: "band-2", title: "Good", score: 75, sort_order: 2 },
  { id: "band-3", title: "Average", score: 50, sort_order: 3 },
  { id: "band-4", title: "Below Average", score: 25, sort_order: 4 },
  { id: "band-5", title: "Poor", score: 0, sort_order: 5 },
];

interface DraftCriterionRow {
  localId: string;
  dbId: string | null;
  name: string;
  weight_percent: number;
  band_descriptions: Record<string, string>;
}

/**
 * Interactive SaaS Rubric Matrix Builder per round with sticky Criteria + Weight % columns and Publish action.
 */
export function RubricBuilder({
  eventId,
  roundNumber = 1,
  activeSavedMode = "rubric",
  roundEvalCount = 0,
  initialRoundCfg,
  initialCriteria,
  onPublishedOrSaved,
}: {
  eventId: string;
  roundNumber?: number;
  activeSavedMode?: "points" | "rubric";
  roundEvalCount?: number;
  initialRoundCfg?: EventRound;
  initialCriteria?: EvaluationCriterion[];
  onPublishedOrSaved?: () => void;
}) {
  const hasPrefetched = Boolean(initialRoundCfg && initialCriteria);

  const [rubricTitle, setRubricTitle] = useState(
    initialRoundCfg?.rubric_title || `Round ${roundNumber} Rubric`
  );
  const [rubricStatus, setRubricStatus] = useState<RubricStatus>(
    initialRoundCfg?.scoring_mode === "rubric" &&
      initialRoundCfg?.criteria_status === "published"
      ? "published"
      : "draft"
  );
  const [bands, setBands] = useState<RubricBand[]>(() =>
    initialRoundCfg &&
    Array.isArray(initialRoundCfg.rubric_bands) &&
    initialRoundCfg.rubric_bands.length > 0
      ? [...initialRoundCfg.rubric_bands].sort((a, b) => a.sort_order - b.sort_order)
      : DEFAULT_BANDS
  );
  const [rows, setRows] = useState<DraftCriterionRow[]>(() =>
    (initialCriteria ?? []).map((c) => ({
      localId: c.id,
      dbId: c.id,
      name: c.name,
      weight_percent: Number(c.weight_percent ?? 20),
      band_descriptions: { ...(c.band_descriptions ?? {}) },
    }))
  );
  const [deletedDbIds, setDeletedDbIds] = useState<string[]>([]);

  const [loading, setLoading] = useState(!hasPrefetched);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadRubric = useCallback(async () => {
    const supabase = createClient();
    const [roundRes, criteriaRes] = await Promise.all([
      supabase
        .from("event_rounds")
        .select("*")
        .eq("event_id", eventId)
        .eq("round_number", roundNumber)
        .maybeSingle(),
      supabase
        .from("evaluation_criteria")
        .select("*")
        .eq("event_id", eventId)
        .eq("round_number", roundNumber)
        .order("sort_order", { ascending: true }),
    ]);

    if (roundRes.error) {
      setError(roundRes.error.message);
      setLoading(false);
      return;
    }

    const roundCfg = roundRes.data as EventRound | null;
    setRubricTitle(roundCfg?.rubric_title || `Round ${roundNumber} Rubric`);
    setRubricStatus(
      roundCfg?.scoring_mode === "rubric" && roundCfg?.criteria_status === "published"
        ? "published"
        : "draft"
    );

    const loadedBands =
      roundCfg &&
      Array.isArray(roundCfg.rubric_bands) &&
      roundCfg.rubric_bands.length > 0
        ? [...roundCfg.rubric_bands].sort((a, b) => a.sort_order - b.sort_order)
        : DEFAULT_BANDS;
    setBands(loadedBands);

    const loadedCriteria = (criteriaRes.data ?? []) as EvaluationCriterion[];
    setRows(
      loadedCriteria.map((c) => ({
        localId: c.id,
        dbId: c.id,
        name: c.name,
        weight_percent: Number(c.weight_percent ?? 20),
        band_descriptions: { ...(c.band_descriptions ?? {}) },
      }))
    );
    setDeletedDbIds([]);
    setLoading(false);
  }, [eventId, roundNumber]);

  useEffect(() => {
    if (hasPrefetched) return;
    const timer = setTimeout(() => {
      loadRubric();
    }, 0);
    return () => clearTimeout(timer);
  }, [hasPrefetched, loadRubric]);

  const totalWeight = useMemo(
    () =>
      rows.reduce(
        (sum, r) => sum + (Number.isFinite(r.weight_percent) ? r.weight_percent : 0),
        0
      ),
    [rows]
  );

  const handleAddCriterion = () => {
    const uniqueId = `new-crit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setRows((prev) => [
      ...prev,
      {
        localId: uniqueId,
        dbId: null,
        name: "",
        weight_percent: 0,
        band_descriptions: {},
      },
    ]);
  };

  const handleDeleteCriterion = (row: DraftCriterionRow) => {
    if (rows.length <= 1) {
      setError("Keep at least 1 criterion row in your rubric.");
      return;
    }
    setError(null);
    if (row.dbId) {
      setDeletedDbIds((prev) => [...prev, row.dbId as string]);
    }
    setRows((prev) => prev.filter((item) => item.localId !== row.localId));
  };

  const handleAddBand = () => {
    const nextNum = bands.length + 1;
    const bandId = `band-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    setBands((prev) => [
      ...prev,
      {
        id: bandId,
        title: `Band ${nextNum}`,
        score: 0,
        sort_order: nextNum,
      },
    ]);
  };

  const handleRemoveBand = (bandId: string) => {
    if (bands.length <= 1) {
      setError("Keep at least 1 rating band column.");
      return;
    }
    setError(null);
    setBands((prev) =>
      prev
        .filter((b) => b.id !== bandId)
        .map((b, idx) => ({ ...b, sort_order: idx + 1 }))
    );
  };

  const handleSaveOrPublish = async (nextStatus: RubricStatus) => {
    setError(null);
    setSuccess(null);

    if (rows.some((r) => !r.name.trim())) {
      setError("Please enter a name for every criterion row before saving.");
      return;
    }

    if (bands.some((b) => !b.title.trim())) {
      setError("Please enter a title for every rating band column.");
      return;
    }

    if (nextStatus === "published" && roundEvalCount > 0 && activeSavedMode !== "rubric") {
      const proceedMode = window.confirm(
        `Round ${roundNumber} already has ${roundEvalCount} evaluation(s) recorded under Simple Points mode. Publishing Rubric Matrix mid-round can affect existing scores. Publish anyway?`
      );
      if (!proceedMode) return;
    }

    if (nextStatus === "published" && Math.abs(totalWeight - 100) > 0.01) {
      const proceed = window.confirm(
        `Your criterion weights currently add up to ${totalWeight.toFixed(
          1
        )}% instead of 100%. Publish anyway?`
      );
      if (!proceed) return;
    }

    setSaving(true);
    try {
      const supabase = createClient();

      const cleanBands = bands.map((b, idx) => ({
        id: b.id,
        title: b.title.trim(),
        score: Number(b.score) || 0,
        sort_order: idx + 1,
      }));

      // Only switch scoring_mode on Publish (so saving a rubric draft doesn't disrupt a live Points round)
      const roundUpdatePayload =
        nextStatus === "published"
          ? {
              scoring_mode: "rubric",
              rubric_title: rubricTitle.trim() || `Round ${roundNumber} Rubric`,
              criteria_status: "published",
              rubric_bands: cleanBands,
            }
          : {
              rubric_title: rubricTitle.trim() || `Round ${roundNumber} Rubric`,
              rubric_bands: cleanBands,
            };

      const { error: roundErr } = await supabase
        .from("event_rounds")
        .update(roundUpdatePayload)
        .eq("event_id", eventId)
        .eq("round_number", roundNumber);

      if (roundErr) throw new Error(roundErr.message);

      if (roundNumber === 1) {
        const eventsPayload =
          nextStatus === "published"
            ? {
                scoring_mode: "rubric",
                rubric_title: rubricTitle.trim() || `Round ${roundNumber} Rubric`,
                rubric_status: "published",
                rubric_bands: cleanBands,
              }
            : {
                rubric_title: rubricTitle.trim() || `Round ${roundNumber} Rubric`,
                rubric_bands: cleanBands,
              };

        await supabase.from("events").update(eventsPayload).eq("id", eventId);
      }

      if (deletedDbIds.length > 0) {
        const { error: delErr } = await supabase
          .from("evaluation_criteria")
          .delete()
          .in("id", deletedDbIds);
        if (delErr) throw new Error(delErr.message);
      }

      for (let idx = 0; idx < rows.length; idx += 1) {
        const row = rows[idx];
        const cleanDescriptions: Record<string, string> = {};
        for (const band of cleanBands) {
          const txt = (row.band_descriptions[band.id] ?? "").trim();
          if (txt) cleanDescriptions[band.id] = txt;
        }

        const payload = {
          event_id: eventId,
          round_number: roundNumber,
          name: row.name.trim(),
          weight_percent: Math.min(100, Math.max(0, Number(row.weight_percent) || 0)),
          band_descriptions: cleanDescriptions,
          sort_order: idx + 1,
        };

        if (row.dbId) {
          const { error: updErr } = await supabase
            .from("evaluation_criteria")
            .update(payload)
            .eq("id", row.dbId);
          if (updErr) throw new Error(updErr.message);
        } else {
          const { error: insErr } = await supabase
            .from("evaluation_criteria")
            .insert({ ...payload, max_score: 10 });
          if (insErr) throw new Error(insErr.message);
        }
      }

      setRubricStatus(nextStatus);
      setSuccess(
        nextStatus === "published"
          ? `Round ${roundNumber} Rubric published! Evaluators in Round ${roundNumber} will score using this weighted rubric matrix.`
          : `Round ${roundNumber} Rubric saved as Draft.`
      );
      await loadRubric();
      onPublishedOrSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save rubric.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingSpinner label="Loading Rubric Builder..." />;

  const matrixGridTemplate = `230px 108px repeat(${bands.length}, minmax(220px, 220px))`;

  return (
    <div className="space-y-4">
      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {/* Builder Control Header */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            RUBRIC BUILDER · ROUND {roundNumber}
          </span>
          <span className="font-semibold text-slate-600 dark:text-slate-300">
            {rows.length} {rows.length === 1 ? "criterion" : "criteria"}
          </span>
          <span className="font-semibold text-slate-600 dark:text-slate-300">
            {bands.length} {bands.length === 1 ? "band" : "bands"}
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 font-bold ${
              rubricStatus === "published"
                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300"
                : "bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300"
            }`}
          >
            {rubricStatus === "published" ? "Published" : "Draft"}
          </span>
          <span
            className={`ml-auto rounded-full px-3 py-0.5 font-semibold ${
              Math.abs(totalWeight - 100) < 0.01
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            Total Weight: {totalWeight.toFixed(0)}%
          </span>
        </div>

        <div className="mt-3">
          <input
            type="text"
            value={rubricTitle}
            onChange={(e) => setRubricTitle(e.target.value)}
            placeholder="Rubric title"
            aria-label="Rubric title"
            className="w-full max-w-2xl rounded-xl border border-slate-300 bg-slate-50/70 px-4 py-2.5 text-base font-medium text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleAddCriterion}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700"
            >
              <PlusCircle className="h-4 w-4" />
              Add criteria
            </button>
            <button
              type="button"
              onClick={handleAddBand}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700"
            >
              <PlusCircle className="h-4 w-4" />
              Add rating band
            </button>
          </div>

          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Tip: scroll the matrix horizontally to view/edit all band columns.
          </span>
        </div>

        {/* Two-Part Interactive Matrix with Sticky Left Columns */}
        <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-slate-50/40 dark:border-slate-800 dark:bg-slate-950/40">
          <div style={{ minWidth: `${338 + bands.length * 220}px` }}>
            <div
              className="grid border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900"
              style={{ gridTemplateColumns: matrixGridTemplate }}
            >
              <div className="sticky left-0 z-20 flex items-end bg-slate-50 px-3 py-3 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:bg-slate-900 dark:text-slate-400">
                CRITERIA
              </div>

              <div className="sticky left-[230px] z-20 flex items-end justify-center border-r border-slate-200 bg-slate-50 px-2 py-3 text-[11px] font-bold uppercase tracking-wide text-slate-500 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                WEIGHT %
              </div>

              {bands.map((band) => (
                <div
                  key={band.id}
                  className="space-y-2 border-r border-slate-200 p-3 last:border-r-0 dark:border-slate-800"
                >
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      BAND TITLE
                    </label>
                    <input
                      type="text"
                      value={band.title}
                      onChange={(e) =>
                        setBands((prev) =>
                          prev.map((b) =>
                            b.id === band.id ? { ...b, title: e.target.value } : b
                          )
                        )
                      }
                      placeholder="e.g. Excellent"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      SCORE
                    </label>
                    <div className="mt-1 flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        max={1000}
                        step={1}
                        value={band.score}
                        onChange={(e) =>
                          setBands((prev) =>
                            prev.map((b) =>
                              b.id === band.id
                                ? { ...b, score: Number(e.target.value) || 0 }
                                : b
                            )
                          )
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveBand(band.id)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-red-600 hover:bg-red-50 dark:border-slate-700 dark:bg-slate-950 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3 w-3" />
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {rows.map((row) => (
                <div
                  key={row.localId}
                  className="grid items-stretch"
                  style={{ gridTemplateColumns: matrixGridTemplate }}
                >
                  <div className="sticky left-0 z-10 bg-white p-2.5 dark:bg-slate-900">
                    <div className="relative h-full">
                      <textarea
                        rows={3}
                        value={row.name}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((item) =>
                              item.localId === row.localId
                                ? { ...item, name: e.target.value }
                                : item
                            )
                          )
                        }
                        placeholder="Criterion name..."
                        className="h-full min-h-[82px] w-full resize-y rounded-lg border border-slate-300 bg-white py-2 pr-8 pl-2.5 text-xs font-medium text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => handleDeleteCriterion(row)}
                        aria-label={`Delete ${row.name || "criterion"}`}
                        className="absolute top-2 right-2 rounded p-1 text-red-500 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="sticky left-[230px] z-10 flex items-center justify-center border-r border-slate-200 bg-white p-2.5 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] dark:border-slate-800 dark:bg-slate-900">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      value={row.weight_percent}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((item) =>
                            item.localId === row.localId
                              ? {
                                  ...item,
                                  weight_percent: Number(e.target.value) || 0,
                                }
                              : item
                          )
                        )
                      }
                      aria-label={`Weight % for ${row.name || "criterion"}`}
                      className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-2 text-center text-xs font-semibold text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>

                  {bands.map((band) => (
                    <div
                      key={band.id}
                      className="border-r border-slate-200 bg-white p-2.5 last:border-r-0 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <textarea
                        rows={3}
                        value={row.band_descriptions[band.id] ?? ""}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((item) =>
                              item.localId === row.localId
                                ? {
                                    ...item,
                                    band_descriptions: {
                                      ...item.band_descriptions,
                                      [band.id]: e.target.value,
                                    },
                                  }
                                : item
                            )
                          )
                        }
                        placeholder={`Describe ${band.title || "band"} performance...`}
                        className="h-full min-h-[82px] w-full resize-y rounded-lg border border-slate-300 bg-white p-2 text-xs text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>

        <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
          Sticky columns: criteria and weight stay visible while you scroll rating
          descriptors.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveOrPublish("published")}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {saving ? "Publishing..." : `Publish Round ${roundNumber} Rubric`}
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveOrPublish("draft")}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Save className="h-4 w-4" />
            Save Draft
          </button>
        </div>
      </div>
    </div>
  );
}
