"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckSquare,
  Download,
  Edit3,
  Loader2,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trophy,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { downloadCsvFile } from "@/lib/export/csv";
import {
  loadRoundResultsSnapshot,
  type LeaderboardRow,
  type RoundResultsSnapshot,
} from "@/lib/results/buildRoundLeaderboard";
import {
  ErrorBanner,
  LoadingSpinner,
  SuccessBanner,
} from "@/components/ui/StatusBanner";
import type { EvaluationCriterion, RubricBand, ScoringMode } from "@/types/database";

/**
 * Admin Results Dashboard per round: leaderboard, team qualification to next round, Admin-only mark editor, and CSV export.
 */
export function ResultsDashboard({
  eventId,
  eventName,
  initialRound = 1,
  totalRounds = 1,
  initialSnapshot,
}: {
  eventId: string;
  eventName: string;
  initialRound?: number;
  totalRounds?: number;
  initialSnapshot?: RoundResultsSnapshot;
}) {
  const [selectedRound, setSelectedRound] = useState(initialRound);
  const [scoringMode, setScoringMode] = useState<ScoringMode>(
    initialSnapshot?.scoringMode ?? "points"
  );
  const [rubricBands, setRubricBands] = useState<RubricBand[]>(
    initialSnapshot?.rubricBands ?? []
  );
  const [criteria, setCriteria] = useState<EvaluationCriterion[]>(
    initialSnapshot?.criteria ?? []
  );
  const [evaluatorsList, setEvaluatorsList] = useState<
    Array<{ id: string; name: string }>
  >(initialSnapshot?.evaluatorsList ?? []);
  const [rows, setRows] = useState<LeaderboardRow[]>(initialSnapshot?.rows ?? []);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "Submitted" | "Draft" | "Pending"
  >("all");
  const [evaluatorFilter, setEvaluatorFilter] = useState("all");
  const [loading, setLoading] = useState(!initialSnapshot);
  const [error, setError] = useState<string | null>(initialSnapshot?.error ?? null);
  const [success, setSuccess] = useState<string | null>(null);

  // Optional AI Award Insights
  const [aiInsights, setAiInsights] = useState<{
    source: string;
    summary: string;
  } | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  // Team Qualification selection for advancing to Round N+1
  const [selectedTeamIds, setSelectedTeamIds] = useState<Set<string>>(
    () => new Set(initialSnapshot?.advancedTeamIds ?? [])
  );
  const [topNInput, setTopNInput] = useState(10);
  const [advancing, setAdvancing] = useState(false);

  // Admin Edit Modal
  const [editingRow, setEditingRow] = useState<LeaderboardRow | null>(null);
  const [editingJudgeSlotId, setEditingJudgeSlotId] = useState<string>("");
  const [editScores, setEditScores] = useState<Record<string, number>>({});
  const [editBands, setEditBands] = useState<Record<string, string | null>>({});
  const [editFeedback, setEditFeedback] = useState("");
  const [editSubmitted, setEditSubmitted] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);

  const skippedInitialRef = useRef(Boolean(initialSnapshot));
  const snapshotsCacheRef = useRef<Record<number, RoundResultsSnapshot>>(
    initialSnapshot ? { [initialSnapshot.roundNumber]: initialSnapshot } : {}
  );

  const applySnapshot = useCallback((snapshot: RoundResultsSnapshot) => {
    setScoringMode(snapshot.scoringMode);
    setRubricBands(snapshot.rubricBands);
    setCriteria(snapshot.criteria);
    setEvaluatorsList(snapshot.evaluatorsList);
    setRows(snapshot.rows);
    setSelectedTeamIds(new Set(snapshot.advancedTeamIds));
    setLoading(false);
  }, []);

  const loadResults = useCallback(
    async (roundNum: number, withSpinner = false) => {
      const cached = snapshotsCacheRef.current[roundNum];
      if (cached && !withSpinner) {
        applySnapshot(cached);
      } else if (withSpinner) {
        setLoading(true);
      }

      setError(null);
      const supabase = createClient();
      const snapshot = await loadRoundResultsSnapshot(supabase, eventId, roundNum);

      if (snapshot.error) {
        setError(snapshot.error);
        setLoading(false);
        return;
      }

      snapshotsCacheRef.current[roundNum] = snapshot;
      applySnapshot(snapshot);
    },
    [applySnapshot, eventId]
  );

  useEffect(() => {
    if (skippedInitialRef.current) {
      skippedInitialRef.current = false;
      return;
    }
    const timer = setTimeout(() => {
      loadResults(selectedRound, false);
    }, 0);
    return () => clearTimeout(timer);
  }, [loadResults, selectedRound]);

  const maxBandScore = useMemo(
    () => Math.max(0, ...rubricBands.map((b) => Number(b.score) || 0)),
    [rubricBands]
  );

  const getCriterionMax = useCallback(
    (c: EvaluationCriterion) => {
      if (scoringMode === "rubric") {
        return Number(
          ((maxBandScore * Number(c.weight_percent ?? 0)) / 100).toFixed(2)
        );
      }
      return Number(c.max_score);
    },
    [maxBandScore, scoringMode]
  );

  const maxPossible = useMemo(
    () => criteria.reduce((sum, c) => sum + getCriterionMax(c), 0),
    [criteria, getCriterionMax]
  );

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (
        evaluatorFilter !== "all" &&
        !row.evaluatorIds.includes(evaluatorFilter)
      ) {
        return false;
      }
      if (!query) return true;
      return (
        row.teamName.toLowerCase().includes(query) ||
        row.projectTitle.toLowerCase().includes(query) ||
        row.evaluatorName.toLowerCase().includes(query) ||
        row.feedback.toLowerCase().includes(query)
      );
    });
  }, [evaluatorFilter, rows, search, statusFilter]);

  const submittedCount = rows.filter((r) => r.status === "Submitted").length;
  const evaluatedRows = rows.filter((r) => r.status !== "Pending");
  const averageScore =
    evaluatedRows.length > 0
      ? evaluatedRows.reduce((s, r) => s + r.totalScore, 0) / evaluatedRows.length
      : 0;
  const topTeam = rows[0];

  const hasNextRound = selectedRound < totalRounds;
  const nextRound = selectedRound + 1;

  const handleToggleTeam = (teamId: string) => {
    setSelectedTeamIds((prev) => {
      const next = new Set(prev);
      if (next.has(teamId)) next.delete(teamId);
      else next.add(teamId);
      return next;
    });
  };

  const handleSelectTopN = () => {
    const count = Math.max(1, Math.min(rows.length, Number(topNInput) || 1));
    setSelectedTeamIds(new Set(rows.slice(0, count).map((r) => r.teamId)));
  };

  const handleQualifyForNextRound = async () => {
    if (!hasNextRound) return;
    if (selectedTeamIds.size === 0) {
      setError("Select at least one team to advance to the next round.");
      return;
    }

    setAdvancing(true);
    setError(null);
    setSuccess(null);

    try {
      const supabase = createClient();
      const chosenIds = Array.from(selectedTeamIds);

      // Promote teams that aren't yet qualified up to nextRound (keep higher rounds intact)
      const promoteIds = chosenIds.filter((id) => {
        const row = rows.find((r) => r.teamId === id);
        return !row || row.maxQualifiedRound < nextRound;
      });

      const chunkSize = 40;
      for (let i = 0; i < promoteIds.length; i += chunkSize) {
        const chunk = promoteIds.slice(i, i + chunkSize);
        const { error: advErr } = await supabase
          .from("teams")
          .update({ max_qualified_round: nextRound })
          .in("id", chunk);
        if (advErr) throw new Error(advErr.message);
      }

      // Revert any previously qualified teams in this round that were unchecked
      const demoteIds = rows
        .filter(
          (r) =>
            !selectedTeamIds.has(r.teamId) && r.maxQualifiedRound >= nextRound
        )
        .map((r) => r.teamId);

      for (let i = 0; i < demoteIds.length; i += chunkSize) {
        const chunk = demoteIds.slice(i, i + chunkSize);
        const { error: demErr } = await supabase
          .from("teams")
          .update({ max_qualified_round: selectedRound })
          .in("id", chunk);
        if (demErr) throw new Error(demErr.message);
      }

      setSuccess(
        `Saved! ${chosenIds.length} team(s) are now qualified for Round ${nextRound}. Next: review Round ${nextRound} Criteria & Schedule before activating Round ${nextRound}.`
      );
      await loadResults(selectedRound, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not qualify teams.");
    } finally {
      setAdvancing(false);
    }
  };

  const populateModalForJudge = (row: LeaderboardRow, slotId: string) => {
    const entry =
      row.judgeEntries.find((j) => j.slotId === slotId) ?? row.judgeEntries[0];
    const initial: Record<string, number> = {};
    const initialBands: Record<string, string | null> = {};
    for (const c of criteria) {
      initial[c.id] = entry ? entry.criterionScores[c.id] ?? 0 : row.criterionScores[c.id] ?? 0;
      initialBands[c.id] = entry ? entry.criterionBands[c.id] ?? null : row.criterionBands[c.id] ?? null;
    }
    setEditingJudgeSlotId(entry?.slotId ?? row.slotId ?? "");
    setEditScores(initial);
    setEditBands(initialBands);
    setEditFeedback(entry?.feedback ?? row.feedback);
    setEditSubmitted(entry ? entry.isSubmitted : row.status === "Submitted");
  };

  const openAdminEdit = (row: LeaderboardRow, targetSlotId?: string) => {
    setEditingRow(row);
    populateModalForJudge(
      row,
      targetSlotId ?? row.judgeEntries[0]?.slotId ?? row.slotId ?? ""
    );
    setError(null);
  };

  const handleSaveAdminEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeEntry =
      editingRow?.judgeEntries.find((j) => j.slotId === editingJudgeSlotId) ??
      editingRow?.judgeEntries[0];
    const targetSlotId = activeEntry?.slotId ?? editingRow?.slotId ?? null;
    const targetEvaluatorId = activeEntry?.evaluatorId ?? editingRow?.evaluatorId ?? null;
    let targetEvalId = activeEntry?.evaluationId ?? editingRow?.evaluationId ?? null;

    if (!editingRow || !targetSlotId || !targetEvaluatorId) {
      setError("Assign this team to an evaluator slot before entering marks.");
      return;
    }

    setSavingEdit(true);
    setError(null);
    setSuccess(null);

    try {
      const supabase = createClient();
      const newTotal = criteria.reduce(
        (sum, c) => sum + (Number(editScores[c.id]) || 0),
        0
      );

      if (!targetEvalId) {
        const { data: created, error: createErr } = await supabase
          .from("evaluations")
          .upsert(
            {
              slot_id: targetSlotId,
              event_id: eventId,
              round_number: selectedRound,
              team_id: editingRow.teamId,
              evaluator_id: targetEvaluatorId,
              feedback: editFeedback,
              total_score: Number(newTotal.toFixed(2)),
              is_submitted: editSubmitted,
            },
            { onConflict: "slot_id" }
          )
          .select("id")
          .single();

        if (createErr || !created) {
          throw new Error(createErr?.message ?? "Failed to create evaluation.");
        }
        targetEvalId = created.id;
      } else {
        const { error: updErr } = await supabase
          .from("evaluations")
          .update({
            feedback: editFeedback,
            total_score: Number(newTotal.toFixed(2)),
            is_submitted: editSubmitted,
          })
          .eq("id", targetEvalId);

        if (updErr) throw new Error(updErr.message);
      }

      const scorePayload = criteria.map((c) => ({
        evaluation_id: targetEvalId as string,
        criterion_id: c.id,
        score: Number(
          Math.min(getCriterionMax(c), Math.max(0, Number(editScores[c.id]) || 0)).toFixed(
            2
          )
        ),
        selected_band_id: editBands[c.id] ?? null,
      }));

      const { error: scoreErr } = await supabase
        .from("evaluation_scores")
        .upsert(scorePayload, { onConflict: "evaluation_id,criterion_id" });

      if (scoreErr) throw new Error(scoreErr.message);

      setSuccess(`Updated Round ${selectedRound} marks for "${editingRow.teamName}".`);
      setEditingRow(null);
      await loadResults(selectedRound, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save changes.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleGenerateAiInsights = async () => {
    setAiLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/ai-summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventName,
          roundNumber: selectedRound,
          maxPossible,
          teams: rows.slice(0, 25).map((r, idx) => ({
            rank: idx + 1,
            teamName: r.teamName,
            projectTitle: r.projectTitle,
            evaluatorName: r.evaluatorName,
            status: r.status,
            totalScore: r.totalScore,
            feedback: r.feedback,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not generate insights.");
      } else {
        setAiInsights({ source: data.source, summary: data.summary });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setAiLoading(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      "Round",
      "Rank",
      "Team Name",
      "Project",
      "Members",
      "Email",
      "Evaluator",
      "Status",
      "Qualified Round",
      ...criteria.map((c) => `${c.name} (/${getCriterionMax(c)})`),
      `Total (/${maxPossible.toFixed(1)})`,
      "Feedback",
    ];

    const dataRows = rows.map((row, idx) => [
      `Round ${selectedRound}`,
      idx + 1,
      row.teamName,
      row.projectTitle,
      row.members,
      row.email,
      row.evaluatorName,
      row.status,
      `Round ${row.maxQualifiedRound}`,
      ...criteria.map((c) =>
        row.criterionScores[c.id] !== undefined
          ? row.criterionScores[c.id].toFixed(1)
          : ""
      ),
      row.totalScore.toFixed(1),
      row.feedback,
    ]);

    const safeName = eventName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    downloadCsvFile(
      `${safeName || "hackeval"}-round-${selectedRound}-results.csv`,
      headers,
      dataRows
    );
  };

  if (loading) return <LoadingSpinner label="Loading results & leaderboard..." />;

  const modalTotal = criteria.reduce(
    (sum, c) => sum + (Number(editScores[c.id]) || 0),
    0
  );

  return (
    <div className="space-y-6">
      {/* Round Tabs */}
      {totalRounds > 1 && (
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: totalRounds }, (_, i) => i + 1).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => {
                setError(null);
                setSuccess(null);
                setAiInsights(null);
                setSelectedRound(r);
              }}
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
                selectedRound === r
                  ? "bg-slate-900 text-white shadow-sm dark:bg-indigo-600"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
              }`}
            >
              Round {r}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Round {selectedRound} Results &amp; Leaderboard
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Live rankings, feedback, and Admin-only mark adjustments for{" "}
            <strong>{eventName}</strong>{" "}
            <span className="text-xs text-slate-500">
              ({scoringMode === "rubric" ? "Weighted Rubric Mode" : "0–10 Points Mode"})
            </span>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleGenerateAiInsights}
            disabled={aiLoading || rows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300"
          >
            {aiLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            AI Award Insights
          </button>
          <button
            type="button"
            onClick={() => loadResults(selectedRound, true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={rows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {aiInsights && (
        <section className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4 dark:border-indigo-900 dark:bg-indigo-950/30">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-indigo-800 dark:text-indigo-300">
              <Sparkles className="h-4 w-4" />
              Round {selectedRound} Award &amp; Judging Summary (
              {aiInsights.source === "gemini" ? "Gemini AI" : "Built-in Digest"})
            </h3>
            <button
              type="button"
              onClick={() => setAiInsights(null)}
              className="rounded p-1 text-slate-500 hover:bg-white dark:hover:bg-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <pre className="mt-2 whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-700 dark:text-slate-200">
            {aiInsights.summary}
          </pre>
        </section>
      )}

      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <span className="text-xs font-semibold uppercase text-slate-500">
            Round {selectedRound} Submitted
          </span>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
            {submittedCount} / {rows.length}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <span className="text-xs font-semibold uppercase text-slate-500">
            Average Score
          </span>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
            {averageScore.toFixed(1)} / {maxPossible.toFixed(1)}
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
          <span className="flex items-center gap-1.5 text-xs font-semibold uppercase text-amber-700 dark:text-amber-400">
            <Trophy className="h-3.5 w-3.5" />
            Current Leader
          </span>
          <p className="mt-1 truncate text-lg font-bold text-slate-900 dark:text-white">
            {topTeam && topTeam.totalScore > 0
              ? `${topTeam.teamName} (${topTeam.totalScore.toFixed(1)})`
              : "No scores yet"}
          </p>
        </div>
      </div>

      {/* Round Qualification Bar (only when there is a next round) */}
      {hasNextRound && rows.length > 0 && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 dark:border-indigo-900 dark:bg-indigo-950/30">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <CheckSquare className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Qualify Teams for Round {nextRound} ({selectedTeamIds.size} selected)
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Select the top teams below (or auto-select Top N), then click{" "}
              <strong>Advance to Round {nextRound}</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={1}
                max={rows.length}
                value={topNInput}
                onChange={(e) => setTopNInput(Number(e.target.value))}
                aria-label="Top N teams"
                className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center text-xs font-semibold dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <button
                type="button"
                onClick={handleSelectTopN}
                className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Select Top N
              </button>
            </div>

            <button
              type="button"
              disabled={advancing}
              onClick={handleQualifyForNextRound}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              {advancing
                ? "Saving..."
                : `Advance Selected to Round ${nextRound}`}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>

            <Link
              href={`/admin/events/${eventId}/criteria?round=${nextRound}`}
              className="rounded-xl border border-indigo-300 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-700 dark:bg-slate-900 dark:text-indigo-300"
            >
              Set Round {nextRound} Criteria →
            </Link>
          </div>
        </section>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search team, project, evaluator, or feedback..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
        >
          <option value="all">All Statuses</option>
          <option value="Submitted">Submitted Only</option>
          <option value="Draft">Drafts</option>
          <option value="Pending">Pending</option>
        </select>

        {evaluatorsList.length > 1 && (
          <select
            value={evaluatorFilter}
            onChange={(e) => setEvaluatorFilter(e.target.value)}
            aria-label="Filter results by evaluator"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          >
            <option value="all">All Evaluators</option>
            {evaluatorsList.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Leaderboard Table */}
      {filteredRows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
          No matching results found for Round {selectedRound}.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              <tr>
                {hasNextRound && <th className="px-3 py-3 text-center">Qualify</th>}
                <th className="px-4 py-3">Rank</th>
                <th className="px-4 py-3">Team &amp; Project</th>
                <th className="px-4 py-3">Evaluator</th>
                <th className="px-4 py-3">Status</th>
                {criteria.map((c) => (
                  <th key={c.id} className="px-3 py-3 text-center">
                    {c.name}
                    {scoringMode === "rubric" && (
                      <span className="block text-[10px] font-normal text-slate-400">
                        {c.weight_percent ?? 0}%
                      </span>
                    )}
                  </th>
                ))}
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">Feedback</th>
                <th className="px-4 py-3 text-right">Admin Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredRows.map((row, idx) => {
                const isMultiJudge = row.judgeEntries.length > 1;
                const rowSpanCount = isMultiJudge ? row.judgeEntries.length + 1 : 1;

                const rankCell = (
                  <td rowSpan={rowSpanCount} className="px-4 py-3 font-bold">
                    <span
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-xs ${
                        idx === 0
                          ? "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300"
                          : idx === 1
                          ? "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200"
                          : idx === 2
                          ? "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300"
                          : "text-slate-500"
                      }`}
                    >
                      #{idx + 1}
                    </span>
                  </td>
                );

                const teamCell = (
                  <td rowSpan={rowSpanCount} className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {row.teamName}
                      </span>
                      {hasNextRound && row.maxQualifiedRound >= nextRound && (
                        <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
                          Qualified → R{nextRound}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {row.projectTitle}
                    </div>
                  </td>
                );

                const qualifyCell = hasNextRound ? (
                  <td rowSpan={rowSpanCount} className="px-3 py-3 text-center">
                    <input
                      type="checkbox"
                      checked={selectedTeamIds.has(row.teamId)}
                      onChange={() => handleToggleTeam(row.teamId)}
                      aria-label={`Qualify ${row.teamName}`}
                      className="h-4 w-4 cursor-pointer rounded accent-indigo-600"
                    />
                  </td>
                ) : null;

                if (!isMultiJudge) {
                  return (
                    <tr key={row.teamId} className="align-top">
                      {qualifyCell}
                      {rankCell}
                      {teamCell}
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                        {row.evaluatorName}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            row.status === "Submitted"
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : row.status === "Draft"
                              ? "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      {criteria.map((c) => (
                        <td
                          key={c.id}
                          className="px-3 py-3 text-center font-mono text-xs text-slate-700 dark:text-slate-300"
                        >
                          {row.criterionScores[c.id] !== undefined
                            ? row.criterionScores[c.id].toFixed(1)
                            : "—"}
                        </td>
                      ))}
                      <td className="px-4 py-3 text-right font-bold text-indigo-600 dark:text-indigo-400">
                        {row.totalScore.toFixed(1)}
                      </td>
                      <td className="max-w-xs px-4 py-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {row.feedback || (
                          <span className="text-slate-400">No feedback</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          disabled={!row.slotId}
                          onClick={() => openAdminEdit(row)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                      </td>
                    </tr>
                  );
                }

                const scoredCount = row.judgeEntries.filter(
                  (j) => j.evaluationId !== null
                ).length;

                return (
                  <Fragment key={row.teamId}>
                    {row.judgeEntries.map((entry, jIdx) => {
                      const entryStatus = entry.isSubmitted
                        ? "Submitted"
                        : entry.evaluationId
                        ? "Draft"
                        : "Pending";
                      return (
                        <tr
                          key={`${row.teamId}-${entry.slotId}-${entry.evaluatorId}`}
                          className="align-top"
                        >
                          {jIdx === 0 && qualifyCell}
                          {jIdx === 0 && rankCell}
                          {jIdx === 0 && teamCell}
                          <td className="px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200">
                            {entry.evaluatorName}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                entryStatus === "Submitted"
                                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                                  : entryStatus === "Draft"
                                  ? "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                                  : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                              }`}
                            >
                              {entryStatus}
                            </span>
                          </td>
                          {criteria.map((c) => (
                            <td
                              key={c.id}
                              className="px-3 py-2.5 text-center font-mono text-xs text-slate-600 dark:text-slate-300"
                            >
                              {entry.evaluationId &&
                              entry.criterionScores[c.id] !== undefined
                                ? entry.criterionScores[c.id].toFixed(1)
                                : "—"}
                            </td>
                          ))}
                          <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold text-slate-800 dark:text-slate-100">
                            {entry.evaluationId !== null
                              ? entry.totalScore.toFixed(1)
                              : "—"}
                          </td>
                          <td className="max-w-xs px-4 py-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                            {entry.feedback || (
                              <span className="text-slate-400">No feedback</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => openAdminEdit(row, entry.slotId)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <Edit3 className="h-3 w-3" />
                              Edit
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {/* Average Row across Evaluators */}
                    <tr className="bg-indigo-50/70 align-middle dark:bg-indigo-950/30">
                      <td className="px-4 py-2.5 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                        Average ({scoredCount || row.judgeEntries.length} Judges)
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            row.status === "Submitted"
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : row.status === "Draft"
                              ? "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      {criteria.map((c) => (
                        <td
                          key={c.id}
                          className="px-3 py-2.5 text-center font-mono text-xs font-bold text-indigo-700 dark:text-indigo-300"
                        >
                          {row.criterionScores[c.id] !== undefined
                            ? row.criterionScores[c.id].toFixed(1)
                            : "—"}
                        </td>
                      ))}
                      <td className="px-4 py-2.5 text-right font-bold text-indigo-600 dark:text-indigo-400">
                        {row.totalScore.toFixed(1)}
                      </td>
                      <td className="max-w-xs px-4 py-2.5 text-xs italic text-slate-500 dark:text-slate-400">
                        Average of {scoredCount || row.judgeEntries.length} evaluator scores
                      </td>
                      <td className="px-4 py-2.5 text-right" />
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Admin Edit Marks Modal */}
      {editingRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Admin Edit Marks — {editingRow.teamName} (Round {selectedRound})
                </h3>
                <p className="text-xs text-slate-500">
                  Only the Admin can edit or unlock submitted marks.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAdminEdit} className="mt-5 space-y-4">
              {editingRow.judgeEntries.length > 1 && (
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-500">
                    Select Evaluator Sheet to Edit (Multi-Judge Panel)
                  </label>
                  <select
                    value={editingJudgeSlotId}
                    onChange={(e) =>
                      populateModalForJudge(editingRow, e.target.value)
                    }
                    className="mt-1 w-full rounded-xl border border-indigo-300 bg-white px-3 py-2 text-xs font-semibold dark:border-indigo-700 dark:bg-slate-950 dark:text-white"
                  >
                    {editingRow.judgeEntries.map((j) => (
                      <option key={j.slotId} value={j.slotId}>
                        {j.evaluatorName} —{" "}
                        {j.evaluationId
                          ? `${j.totalScore.toFixed(1)} (${
                              j.isSubmitted ? "Submitted" : "Draft"
                            })`
                          : "Pending"}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {criteria.map((c) => {
                const critMax = getCriterionMax(c);
                return (
                  <div
                    key={c.id}
                    className="space-y-2 rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-800"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <label className="text-sm font-medium text-slate-800 dark:text-slate-200">
                        {c.name}{" "}
                        <span className="text-xs text-slate-400">
                          (/{critMax.toFixed(1)})
                        </span>
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={critMax}
                        step={0.5}
                        value={editScores[c.id] ?? 0}
                        onChange={(e) => {
                          const val = Math.min(
                            critMax,
                            Math.max(0, Number(e.target.value) || 0)
                          );
                          setEditScores((prev) => ({ ...prev, [c.id]: val }));
                        }}
                        className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center text-sm font-bold dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                    </div>

                    {scoringMode === "rubric" && rubricBands.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {rubricBands.map((band) => (
                          <button
                            key={band.id}
                            type="button"
                            onClick={() => {
                              const weighted = Number(
                                (
                                  (Number(band.score) * Number(c.weight_percent ?? 0)) /
                                  100
                                ).toFixed(2)
                              );
                              setEditScores((prev) => ({ ...prev, [c.id]: weighted }));
                              setEditBands((prev) => ({ ...prev, [c.id]: band.id }));
                            }}
                            className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                              editBands[c.id] === band.id
                                ? "border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300"
                                : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                            }`}
                          >
                            {band.title} ({band.score})
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="flex items-center justify-between rounded-xl bg-indigo-50 px-4 py-2.5 text-sm font-bold text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200">
                <span>New Total</span>
                <span>
                  {modalTotal.toFixed(1)} / {maxPossible.toFixed(1)}
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-500">
                  Feedback
                </label>
                <textarea
                  rows={3}
                  value={editFeedback}
                  onChange={(e) => setEditFeedback(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={editSubmitted}
                  onChange={(e) => setEditSubmitted(e.target.checked)}
                  className="h-4 w-4 rounded accent-indigo-600"
                />
                Keep evaluation locked as Submitted (uncheck to let evaluator edit again)
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingRow(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  {savingEdit ? "Saving..." : "Save Admin Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
