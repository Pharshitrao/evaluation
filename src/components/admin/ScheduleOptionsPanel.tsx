"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Clock,
  Coffee,
  Loader2,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import type { EvaluatorProfile } from "@/types/database";
import type {
  BreakInterval,
  CompareRuleMode,
  EvaluatorScheduleRule,
  PanelTimingMode,
  ParsedAiSchedulePlan,
} from "@/lib/scheduling/scheduleTypes";

interface ScheduleOptionsPanelProps {
  eventId: string;
  evaluators: EvaluatorProfile[];
  resolvedCompareField: string;
  availableTracks: string[];
  teamsPayload: Array<{ id: string; team_name: string }>;
  // Optional feature toggles
  showAiAssistant: boolean;
  setShowAiAssistant: (v: boolean) => void;
  showBreaks: boolean;
  setShowBreaks: (v: boolean) => void;
  showCompareRule: boolean;
  setShowCompareRule: (v: boolean) => void;
  showEvaluatorRules: boolean;
  setShowEvaluatorRules: (v: boolean) => void;
  showMultiJudge: boolean;
  setShowMultiJudge: (v: boolean) => void;
  // Config state
  breaks: BreakInterval[];
  setBreaks: React.Dispatch<React.SetStateAction<BreakInterval[]>>;
  autoBreakEvery: number;
  setAutoBreakEvery: (n: number) => void;
  autoBreakMinutes: number;
  setAutoBreakMinutes: (n: number) => void;
  cutoffTime: string;
  setCutoffTime: (v: string) => void;
  compareRuleMode: CompareRuleMode;
  setCompareRuleMode: (m: CompareRuleMode) => void;
  judgesPerTeam: number;
  setJudgesPerTeam: (n: number) => void;
  panelTimingMode: PanelTimingMode;
  setPanelTimingMode: (m: PanelTimingMode) => void;
  useEvaluatorGroups: boolean;
  setUseEvaluatorGroups: (v: boolean) => void;
  evaluatorRules: Record<string, EvaluatorScheduleRule>;
  setEvaluatorRules: React.Dispatch<
    React.SetStateAction<Record<string, EvaluatorScheduleRule>>
  >;
  // AI callback
  onApplyAiPlan: (plan: ParsedAiSchedulePlan) => void;
  onSaveEvaluatorDefaults: () => Promise<void>;
  savingDefaults: boolean;
}

const EXAMPLE_PROMPTS = [
  "Add a 45 min lunch break from 1:00 PM to 1:45 PM and finish by 5:00 PM",
  "Insert a 10 min break every 5 teams and avoid same college evaluators",
  "Use 2 judges per team and match evaluators by track",
];

/**
 * Optional toggle-driven add-ons drawer for SlotScheduler (AI assistant, breaks, cutoff, judge availability, conflict/track rules, and panel judging).
 */
export function ScheduleOptionsPanel({
  eventId,
  evaluators,
  resolvedCompareField,
  availableTracks,
  teamsPayload,
  showAiAssistant,
  setShowAiAssistant,
  showBreaks,
  setShowBreaks,
  showCompareRule,
  setShowCompareRule,
  showEvaluatorRules,
  setShowEvaluatorRules,
  showMultiJudge,
  setShowMultiJudge,
  breaks,
  setBreaks,
  autoBreakEvery,
  setAutoBreakEvery,
  autoBreakMinutes,
  setAutoBreakMinutes,
  cutoffTime,
  setCutoffTime,
  compareRuleMode,
  setCompareRuleMode,
  judgesPerTeam,
  setJudgesPerTeam,
  panelTimingMode,
  setPanelTimingMode,
  useEvaluatorGroups,
  setUseEvaluatorGroups,
  evaluatorRules,
  setEvaluatorRules,
  onApplyAiPlan,
  onSaveEvaluatorDefaults,
  savingDefaults,
}: ScheduleOptionsPanelProps) {
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const [newBreakLabel, setNewBreakLabel] = useState("Lunch Break");
  const [newBreakStart, setNewBreakStart] = useState("13:00");
  const [newBreakEnd, setNewBreakEnd] = useState("13:45");

  const handleRunAiPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    setAiError(null);
    setAiMessage(null);

    try {
      const res = await fetch("/api/admin/ai-schedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: aiPrompt,
          evaluators,
          teams: teamsPayload,
          availableTracks,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAiError(data.error ?? "Could not parse instructions.");
      } else if (data.plan) {
        onApplyAiPlan(data.plan as ParsedAiSchedulePlan);
        setAiMessage(
          `${data.plan.summary} (${
            data.plan.source === "gemini" ? "Gemini AI" : "Built-in Smart Parser"
          })`
        );
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setAiLoading(false);
    }
  };

  const handleAddBreak = () => {
    if (!newBreakStart || !newBreakEnd || newBreakEnd <= newBreakStart) return;
    setBreaks((prev) => [
      ...prev,
      {
        id: `brk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        label: newBreakLabel.trim() || "Break",
        start: newBreakStart,
        end: newBreakEnd,
      },
    ]);
  };

  const updateJudgeRule = (
    evaluatorId: string,
    patch: Partial<EvaluatorScheduleRule>
  ) => {
    setEvaluatorRules((prev) => ({
      ...prev,
      [evaluatorId]: {
        ...(prev[evaluatorId] ?? {}),
        ...patch,
        evaluatorId,
      },
    }));
  };

  const evaluatorsWithOrg = evaluators.filter(
    (ev) => (ev.organization ?? "").trim() !== ""
  ).length;

  const detectedPanels = (() => {
    const map = new Map<string, number>();
    for (const ev of evaluators) {
      const g = (evaluatorRules[ev.id]?.panelGroup ?? ev.panel_group ?? "").trim();
      if (g) map.set(g, (map.get(g) ?? 0) + 1);
    }
    return Array.from(map.entries());
  })();

  const handleQuickAssignGroups = (size: number) => {
    setEvaluatorRules((prev) => {
      const next = { ...prev };
      evaluators.forEach((ev, idx) => {
        next[ev.id] = {
          ...(next[ev.id] ?? {}),
          panelGroup: size > 0 ? `Panel ${Math.floor(idx / size) + 1}` : "",
          evaluatorId: ev.id,
        };
      });
      return next;
    });
    if (size > 0) {
      setUseEvaluatorGroups(true);
      setJudgesPerTeam(size);
      setPanelTimingMode("together");
    } else {
      setUseEvaluatorGroups(false);
    }
  };

  return (
    <div className="mt-5 space-y-4 border-t border-slate-100 pt-4 dark:border-slate-800">
      <div>
        <span className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Optional Scheduling Controls (Include Only What You Need)
        </span>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800">
            <input
              type="checkbox"
              checked={showAiAssistant}
              onChange={(e) => setShowAiAssistant(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-indigo-600"
            />
            <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            AI Rule Assistant
          </label>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800">
            <input
              type="checkbox"
              checked={showBreaks}
              onChange={(e) => setShowBreaks(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-indigo-600"
            />
            <Coffee className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            Breaks &amp; Cutoff Time
          </label>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800">
            <input
              type="checkbox"
              checked={showCompareRule}
              onChange={(e) => setShowCompareRule(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-indigo-600"
            />
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            College / Track Compare Rule
          </label>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800">
            <input
              type="checkbox"
              checked={showEvaluatorRules}
              onChange={(e) => setShowEvaluatorRules(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-indigo-600"
            />
            <Clock className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            Judge Windows, Caps &amp; Tracks
          </label>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800">
            <input
              type="checkbox"
              checked={showMultiJudge}
              onChange={(e) => setShowMultiJudge(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-indigo-600"
            />
            <Users className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
            Multi-Judge / Panel Mode
          </label>
        </div>
      </div>

      {/* 1. AI Assistant */}
      {showAiAssistant && (
        <form
          onSubmit={handleRunAiPrompt}
          className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/20"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
              <Sparkles className="h-4 w-4" />
              AI Scheduling Assistant (Plain English Instructions)
            </h4>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Describe breaks, time limits, tracks, or judge availability — then review &amp;
              auto-divide
            </span>
          </div>

          <textarea
            rows={2}
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder="e.g. Add lunch break 1:00 PM to 1:45 PM, give 12 mins per team, Dr. Priya available 10:00 AM to 1:00 PM, 2 judges per team..."
            className="mt-2.5 w-full rounded-xl border border-indigo-200 bg-white p-3 text-xs outline-none focus:border-indigo-500 dark:border-indigo-900 dark:bg-slate-950 dark:text-white"
          />

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {EXAMPLE_PROMPTS.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => setAiPrompt(ex)}
                  className="rounded-lg border border-indigo-200 bg-white px-2 py-1 text-[11px] text-indigo-700 hover:bg-indigo-50 dark:border-indigo-900 dark:bg-slate-900 dark:text-indigo-300"
                >
                  + {ex.slice(0, 44)}...
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={aiLoading || !aiPrompt.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {aiLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Parsing Rules...
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  Apply AI Rules
                </>
              )}
            </button>
          </div>

          {aiError && (
            <p className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">
              {aiError}
            </p>
          )}
          {aiMessage && (
            <p className="mt-2 rounded-lg bg-white/80 px-3 py-2 text-xs text-slate-700 dark:bg-slate-900 dark:text-slate-200">
              {aiMessage}
            </p>
          )}
        </form>
      )}

      {/* 2. Scheduled Breaks & Cutoff Time */}
      {showBreaks && (
        <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
          <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
            <Coffee className="h-4 w-4" />
            Scheduled Breaks, Periodic Rest &amp; Cutoff Time
          </h4>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Break Name
              </label>
              <input
                type="text"
                value={newBreakLabel}
                onChange={(e) => setNewBreakLabel(e.target.value)}
                placeholder="Lunch / Tea Break"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Break From
              </label>
              <input
                type="time"
                value={newBreakStart}
                onChange={(e) => setNewBreakStart(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Break To
              </label>
              <input
                type="time"
                value={newBreakEnd}
                onChange={(e) => setNewBreakEnd(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={handleAddBreak}
                className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Break Block
              </button>
            </div>
          </div>

          {breaks.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {breaks.map((b) => (
                <span
                  key={b.id}
                  className="inline-flex items-center gap-2 rounded-full border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-slate-800 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-200"
                >
                  {b.label}: {b.start}–{b.end}
                  <button
                    type="button"
                    onClick={() =>
                      setBreaks((prev) => prev.filter((item) => item.id !== b.id))
                    }
                    className="text-red-500 hover:text-red-700"
                    aria-label={`Remove ${b.label}`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="grid gap-3 border-t border-amber-200/70 pt-3 sm:grid-cols-3 dark:border-amber-900/40">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Auto-Break Every N Teams (0 = Off)
              </label>
              <input
                type="number"
                min={0}
                max={50}
                value={autoBreakEvery}
                onChange={(e) => setAutoBreakEvery(Math.max(0, Number(e.target.value)))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Auto-Break Duration (Minutes)
              </label>
              <input
                type="number"
                min={0}
                max={120}
                value={autoBreakMinutes}
                onChange={(e) =>
                  setAutoBreakMinutes(Math.max(0, Number(e.target.value)))
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Event Cutoff Time (Warn If Exceeded)
              </label>
              <input
                type="time"
                value={cutoffTime}
                onChange={(e) => setCutoffTime(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>
        </div>
      )}

      {/* 3. Compare Field Rule */}
      {showCompareRule && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
              Compare Field Rule ({resolvedCompareField})
            </h4>
            <Link
              href={`/admin/events/${eventId}/participants`}
              className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Change compare column →
            </Link>
          </div>

          <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
            {[
              {
                id: "off" as const,
                title: "Off (Ignore)",
                desc: "Distribute evenly regardless of organization or track.",
              },
              {
                id: "avoid" as const,
                title: "Avoid Match (Conflict Check)",
                desc: `Skip judges matching team's ${resolvedCompareField} (${evaluatorsWithOrg}/${evaluators.length} orgs set).`,
              },
              {
                id: "require" as const,
                title: "Require Match (Track / Specialist)",
                desc: `Prefer judges whose specialty/org matches team's ${resolvedCompareField}.`,
              },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setCompareRuleMode(opt.id)}
                className={`rounded-xl border-2 p-2.5 text-left transition ${
                  compareRuleMode === opt.id
                    ? "border-emerald-600 bg-white dark:border-emerald-500 dark:bg-slate-900"
                    : "border-slate-200 bg-white/60 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950"
                }`}
              >
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  {opt.title}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                  {opt.desc}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 4. Per-Evaluator Time Windows, Max Teams & Track Specialty */}
      {showEvaluatorRules && (
        <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/50 p-4 dark:border-blue-900/50 dark:bg-blue-950/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-blue-800 dark:text-blue-300">
                <Clock className="h-4 w-4" />
                Evaluator Availability Windows, Max Teams &amp; Track Preferences
              </h4>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Leave any field blank if that evaluator has no restriction.
                {availableTracks.length > 0
                  ? ` Detected tracks: ${availableTracks.slice(0, 6).join(", ")}`
                  : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {evaluators.length >= 3 && (
                <button
                  type="button"
                  onClick={() => handleQuickAssignGroups(3)}
                  className="rounded-lg border border-purple-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-purple-700 hover:bg-purple-50 dark:border-purple-800 dark:bg-slate-900 dark:text-purple-300"
                >
                  Group in 3s
                </button>
              )}
              <button
                type="button"
                onClick={onSaveEvaluatorDefaults}
                disabled={savingDefaults}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {savingDefaults ? "Saving..." : "Save Defaults"}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-blue-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                <tr>
                  <th className="px-3 py-2">Evaluator</th>
                  <th className="px-3 py-2">Panel / Group</th>
                  <th className="px-3 py-2">From</th>
                  <th className="px-3 py-2">To</th>
                  <th className="px-3 py-2">Max Teams</th>
                  <th className="px-3 py-2">Preferred Track / Keyword</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {evaluators.map((ev) => {
                  const rule = evaluatorRules[ev.id] ?? {
                    evaluatorId: ev.id,
                    panelGroup: ev.panel_group ?? "",
                    availableFrom: ev.available_from?.slice(0, 5) ?? "",
                    availableTo: ev.available_to?.slice(0, 5) ?? "",
                    maxTeams: ev.max_teams ?? null,
                    preferredTracks: ev.specialty ?? "",
                  };
                  return (
                    <tr key={ev.id}>
                      <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white">
                        {ev.name}
                        {ev.organization ? (
                          <span className="block text-[10px] font-normal text-slate-500">
                            {ev.organization}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          value={rule.panelGroup ?? ev.panel_group ?? ""}
                          onChange={(e) =>
                            updateJudgeRule(ev.id, { panelGroup: e.target.value })
                          }
                          placeholder="e.g. Panel 1"
                          className="w-28 rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="time"
                          value={rule.availableFrom ?? ""}
                          onChange={(e) =>
                            updateJudgeRule(ev.id, { availableFrom: e.target.value })
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="time"
                          value={rule.availableTo ?? ""}
                          onChange={(e) =>
                            updateJudgeRule(ev.id, { availableTo: e.target.value })
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min={1}
                          placeholder="Unlimited"
                          value={rule.maxTeams ?? ""}
                          onChange={(e) =>
                            updateJudgeRule(ev.id, {
                              maxTeams: e.target.value ? Number(e.target.value) : null,
                            })
                          }
                          className="w-20 rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          value={rule.preferredTracks ?? ""}
                          onChange={(e) =>
                            updateJudgeRule(ev.id, { preferredTracks: e.target.value })
                          }
                          placeholder="e.g. Agentic AI, EdTech"
                          className="w-full min-w-[160px] rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5. Multi-Judge / Panel Mode */}
      {showMultiJudge && (
        <div className="space-y-4 rounded-xl border border-purple-200 bg-purple-50/50 p-4 dark:border-purple-900/50 dark:bg-purple-950/20">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-purple-800 dark:text-purple-300">
                <Users className="h-4 w-4" />
                Multi-Judge / Panel Group Mode (3+ Evaluators per Team)
              </h4>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                Every evaluator keeps their own separate login &amp; scoring sheet, and
                scores are averaged on Results.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {evaluators.length >= 3 && (
                <button
                  type="button"
                  onClick={() => handleQuickAssignGroups(3)}
                  className="rounded-lg border border-purple-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-purple-700 hover:bg-purple-50 dark:border-purple-800 dark:bg-slate-900 dark:text-purple-300"
                >
                  Auto-Group into Panels of 3
                </button>
              )}
              <label
                htmlFor="judges-per-team-select"
                className="text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Evaluators per Team:
              </label>
              <input
                id="judges-per-team-select"
                type="number"
                min={1}
                max={Math.max(1, evaluators.length)}
                value={judgesPerTeam}
                onChange={(e) =>
                  setJudgesPerTeam(
                    Math.min(
                      Math.max(1, evaluators.length),
                      Math.max(1, Math.floor(Number(e.target.value) || 1))
                    )
                  )
                }
                className="w-16 rounded-lg border border-purple-300 bg-white px-2.5 py-1.5 text-center text-sm font-bold dark:border-purple-800 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>

          {/* Group Mode Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-purple-200/80 bg-white/80 p-3 dark:border-purple-900/50 dark:bg-slate-900/80">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                checked={useEvaluatorGroups}
                onChange={(e) => setUseEvaluatorGroups(e.target.checked)}
                className="h-4 w-4 rounded accent-purple-600"
              />
              Assign teams using Panel Groups
            </label>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {detectedPanels.length > 0
                ? `Active groups: ${detectedPanels
                    .map(([g, c]) => `${g} (${c})`)
                    .join(" · ")}`
                : "No panel group names set — click Auto-Group above or set groups on Evaluators page."}
            </span>
          </div>

          {/* Timing Mode: Panel Together vs Separate Visits */}
          <div className="grid gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setPanelTimingMode("together")}
              className={`rounded-xl border-2 p-3 text-left transition ${
                panelTimingMode === "together"
                  ? "border-purple-600 bg-white dark:border-purple-500 dark:bg-slate-900"
                  : "border-slate-200 bg-white/60 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950"
              }`}
            >
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                Panel Together (Same Time Slot)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                All evaluators assigned to a team get the exact same slot time (e.g. 3
                judges evaluate together in 1 panel at 10:00–10:15).
              </p>
            </button>

            <button
              type="button"
              onClick={() => setPanelTimingMode("staggered")}
              className={`rounded-xl border-2 p-3 text-left transition ${
                panelTimingMode === "staggered"
                  ? "border-purple-600 bg-white dark:border-purple-500 dark:bg-slate-900"
                  : "border-slate-200 bg-white/60 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950"
              }`}
            >
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                Separate Visits (Staggered Times)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                Team meets each evaluator one-by-one in non-overlapping time slots (e.g.
                10:00, 10:15, 10:30).
              </p>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
