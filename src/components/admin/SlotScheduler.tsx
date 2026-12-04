"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  Download,
  FileSpreadsheet,
  Save,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { downloadCsvFile } from "@/lib/export/csv";
import {
  detectSuggestedCompareField,
  getTeamCompareValue,
  hasTeamEvaluatorConflict,
} from "@/lib/scheduling/conflictCheck";
import {
  generateEvenDraftSlots,
  recalculateDraftSlotTimes,
  type DraftSlot,
} from "@/lib/scheduling/autoAssign";
import {
  ErrorBanner,
  LoadingSpinner,
  SuccessBanner,
} from "@/components/ui/StatusBanner";
import type { EvaluatorProfile, HackathonEvent, Slot, Team } from "@/types/database";

/**
 * Admin slot scheduler per round: filters to qualified teams, previews even split, downloads slot sheets, and saves slots.
 */
export function SlotScheduler({
  eventId,
  initialRound = 1,
  totalRounds = 1,
  initialEvent,
  initialTeams,
  initialEvaluators,
  initialSlots,
}: {
  eventId: string;
  initialRound?: number;
  totalRounds?: number;
  initialEvent?: HackathonEvent;
  initialTeams?: Team[];
  initialEvaluators?: EvaluatorProfile[];
  initialSlots?: Slot[];
}) {
  const hasPrefetched = Boolean(
    initialEvent && initialTeams && initialEvaluators && initialSlots
  );

  const [selectedRound, setSelectedRound] = useState(initialRound);
  const [event, setEvent] = useState<HackathonEvent | null>(initialEvent ?? null);
  const [allTeams, setAllTeams] = useState<Team[]>(initialTeams ?? []);
  const [evaluators, setEvaluators] = useState<EvaluatorProfile[]>(
    initialEvaluators ?? []
  );
  const [allSavedSlots, setAllSavedSlots] = useState<Slot[]>(initialSlots ?? []);
  const [draftSlots, setDraftSlots] = useState<DraftSlot[]>([]);

  const [slotDate, setSlotDate] = useState(
    initialEvent?.event_date || new Date().toISOString().slice(0, 10)
  );
  const [startTime, setStartTime] = useState(
    initialEvent?.start_time ? initialEvent.start_time.slice(0, 5) : "10:00"
  );
  const [minutesPerTeam, setMinutesPerTeam] = useState(
    initialEvent?.minutes_per_team ?? 10
  );
  const [gapMinutes, setGapMinutes] = useState(initialEvent?.gap_minutes ?? 2);
  const [avoidConflicts, setAvoidConflicts] = useState(true);

  const [loading, setLoading] = useState(!hasPrefetched);
  const [saving, setSaving] = useState(false);
  const [updatingSlotId, setUpdatingSlotId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const supabase = createClient();

    const [eventRes, teamsRes, evalsRes, slotsRes] = await Promise.all([
      supabase.from("events").select("*").eq("id", eventId).single(),
      supabase
        .from("teams")
        .select("*")
        .eq("event_id", eventId)
        .order("created_at", { ascending: true }),
      supabase
        .from("evaluators")
        .select("*")
        .eq("event_id", eventId)
        .order("created_at", { ascending: true }),
      supabase
        .from("slots")
        .select("*")
        .eq("event_id", eventId)
        .order("slot_date", { ascending: true })
        .order("start_time", { ascending: true }),
    ]);

    if (eventRes.error) {
      setError(eventRes.error.message);
    } else if (eventRes.data) {
      const ev = eventRes.data as HackathonEvent;
      setEvent(ev);
      if (ev.event_date) setSlotDate(ev.event_date);
      if (ev.start_time) setStartTime(ev.start_time.slice(0, 5));
      setMinutesPerTeam(ev.minutes_per_team);
      setGapMinutes(ev.gap_minutes);
    }

    setAllTeams((teamsRes.data ?? []) as Team[]);
    setEvaluators((evalsRes.data ?? []) as EvaluatorProfile[]);
    setAllSavedSlots((slotsRes.data ?? []) as Slot[]);
    setLoading(false);
  }, [eventId]);

  useEffect(() => {
    if (hasPrefetched) return;
    const timer = setTimeout(() => {
      loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [hasPrefetched, loadData]);

  const qualifiedTeams = useMemo(
    () => allTeams.filter((t) => (t.max_qualified_round ?? 1) >= selectedRound),
    [allTeams, selectedRound]
  );

  const savedSlotsForRound = useMemo(
    () => allSavedSlots.filter((s) => (s.round_number ?? 1) === selectedRound),
    [allSavedSlots, selectedRound]
  );

  const teamMap = useMemo(
    () => new Map(allTeams.map((t) => [t.id, t])),
    [allTeams]
  );

  const evaluatorMap = useMemo(
    () => new Map(evaluators.map((ev) => [ev.id, ev])),
    [evaluators]
  );

  const resolvedCompareField = useMemo(
    () =>
      event?.conflict_field_key ||
      detectSuggestedCompareField(allTeams) ||
      "College / Organization",
    [allTeams, event?.conflict_field_key]
  );

  const evaluatorsWithOrgCount = useMemo(
    () => evaluators.filter((ev) => (ev.organization ?? "").trim() !== "").length,
    [evaluators]
  );

  const draftConflictCount = useMemo(
    () => draftSlots.filter((s) => s.has_conflict).length,
    [draftSlots]
  );

  const exportScheduleRows = useCallback(
    async (
      source: Array<{
        team_id: string;
        evaluator_id: string;
        slot_date: string;
        start_time: string;
        end_time: string;
      }>,
      format: "csv" | "xlsx",
      suffix: string
    ) => {
      const headers = [
        "Round",
        "Slot #",
        "Team Name",
        `Team (${resolvedCompareField})`,
        "Project",
        "Members",
        "Team Email",
        "Evaluator Name",
        "Evaluator Org",
        "Evaluator Email",
        "Meeting Link",
        "Date",
        "Start Time",
        "End Time",
      ];

      const rows = source.map((slot, idx) => {
        const team = teamMap.get(slot.team_id);
        const evaluator = evaluatorMap.get(slot.evaluator_id);
        const teamOrg = team
          ? getTeamCompareValue(
              team,
              event?.conflict_field_key || detectSuggestedCompareField(allTeams)
            )
          : "";
        return [
          `Round ${selectedRound}`,
          idx + 1,
          team?.team_name ?? "",
          teamOrg,
          team?.project_title ?? "",
          team?.members ?? "",
          team?.email ?? "",
          evaluator?.name ?? "",
          evaluator?.organization ?? "",
          evaluator?.email ?? "",
          evaluator?.meeting_link ?? "",
          slot.slot_date,
          slot.start_time.slice(0, 5),
          slot.end_time.slice(0, 5),
        ];
      });

      const baseSlug = (event?.name ?? "hackeval")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");

      if (format === "csv") {
        downloadCsvFile(
          `${baseSlug}-round-${selectedRound}-${suffix}.csv`,
          headers,
          rows
        );
      } else {
        const XLSX = await import("xlsx");
        const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, sheet, `Round ${selectedRound}`);
        XLSX.writeFile(wb, `${baseSlug}-round-${selectedRound}-${suffix}.xlsx`);
      }
    },
    [
      allTeams,
      evaluatorMap,
      event?.conflict_field_key,
      event?.name,
      resolvedCompareField,
      selectedRound,
      teamMap,
    ]
  );

  const handleGeneratePreview = () => {
    setError(null);
    setSuccess(null);

    if (qualifiedTeams.length === 0) {
      setError(
        selectedRound === 1
          ? "Upload participant teams first before scheduling."
          : `No teams have been qualified for Round ${selectedRound} yet. Go to Results → Round ${
              selectedRound - 1
            } to select qualified teams.`
      );
      return;
    }
    if (evaluators.length === 0) {
      setError("Add at least one evaluator for this event before scheduling.");
      return;
    }

    const generated = generateEvenDraftSlots(
      qualifiedTeams,
      evaluators,
      slotDate,
      startTime,
      minutesPerTeam,
      gapMinutes,
      {
        avoidConflicts,
        conflictFieldKey: event?.conflict_field_key || detectSuggestedCompareField(allTeams),
      }
    );
    setDraftSlots(generated);
  };

  const handleReassignDraft = (teamId: string, newEvaluatorId: string) => {
    const assignments = draftSlots
      .map((slot) => {
        const team = teamMap.get(slot.team_id);
        if (!team) return null;
        return {
          team,
          evaluator_id:
            slot.team_id === teamId ? newEvaluatorId : slot.evaluator_id,
        };
      })
      .filter((x): x is { team: Team; evaluator_id: string } => x !== null);

    setDraftSlots(
      recalculateDraftSlotTimes(
        assignments,
        evaluators,
        slotDate,
        startTime,
        minutesPerTeam,
        gapMinutes,
        event?.conflict_field_key || detectSuggestedCompareField(allTeams)
      )
    );
  };

  const handleConfirmSchedule = async () => {
    if (draftSlots.length === 0) return;

    if (savedSlotsForRound.length > 0) {
      const ok = window.confirm(
        `Confirming this schedule will replace the saved Round ${selectedRound} slots. Continue?`
      );
      if (!ok) return;
    }

    setSaving(true);
    setError(null);
    setSuccess(null);

    const supabase = createClient();

    await supabase
      .from("events")
      .update({
        event_date: slotDate,
        start_time: startTime,
        minutes_per_team: minutesPerTeam,
        gap_minutes: gapMinutes,
      })
      .eq("id", eventId);

    const { error: delErr } = await supabase
      .from("slots")
      .delete()
      .eq("event_id", eventId)
      .eq("round_number", selectedRound);

    if (delErr) {
      setError(delErr.message);
      setSaving(false);
      return;
    }

    const payload = draftSlots.map((slot) => ({
      event_id: eventId,
      round_number: selectedRound,
      team_id: slot.team_id,
      evaluator_id: slot.evaluator_id,
      slot_date: slot.slot_date,
      start_time: slot.start_time,
      end_time: slot.end_time,
      sort_order: slot.sort_order,
    }));

    const { error: insertErr } = await supabase.from("slots").insert(payload);

    if (insertErr) {
      setError(insertErr.message);
    } else {
      setDraftSlots([]);
      setSuccess(
        `Confirmed and saved ${payload.length} Round ${selectedRound} judging slots!`
      );
      await loadData();
    }
    setSaving(false);
  };

  const handleSaveManualSlot = async (slot: Slot) => {
    setUpdatingSlotId(slot.id);
    setError(null);
    setSuccess(null);

    const supabase = createClient();
    const { error: updateErr } = await supabase
      .from("slots")
      .update({
        evaluator_id: slot.evaluator_id,
        slot_date: slot.slot_date,
        start_time: slot.start_time,
        end_time: slot.end_time,
      })
      .eq("id", slot.id);

    if (updateErr) {
      setError(updateErr.message);
    } else {
      await supabase
        .from("evaluations")
        .update({ evaluator_id: slot.evaluator_id })
        .eq("slot_id", slot.id);
      setSuccess("Updated slot assignment.");
    }
    setUpdatingSlotId(null);
  };

  const evaluatorCountsInDraft = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ev of evaluators) counts.set(ev.id, 0);
    for (const s of draftSlots) {
      counts.set(s.evaluator_id, (counts.get(s.evaluator_id) ?? 0) + 1);
    }
    return counts;
  }, [draftSlots, evaluators]);

  if (loading) return <LoadingSpinner label="Loading schedule setup..." />;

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
                setDraftSlots([]);
                setError(null);
                setSuccess(null);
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

      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Slot Scheduler — {event?.name} (Round {selectedRound})
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {qualifiedTeams.length} qualified teams for Round {selectedRound} ·{" "}
          {evaluators.length} evaluators. Divide teams evenly, adjust before confirming,
          and download slot schedules for teams.
        </p>
      </div>

      {selectedRound > 1 && qualifiedTeams.length === 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          No teams have been qualified for Round {selectedRound} yet.{" "}
          <Link
            href={`/admin/events/${eventId}/results?round=${selectedRound - 1}`}
            className="font-bold underline"
          >
            Go to Round {selectedRound - 1} Results
          </Link>{" "}
          to select and advance qualified teams first.
        </div>
      )}

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {/* Timing Controls */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
          <CalendarClock className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          Round {selectedRound} Schedule Settings
        </h3>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Date
            </label>
            <input
              type="date"
              value={slotDate}
              onChange={(e) => setSlotDate(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Start Time
            </label>
            <input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Minutes per Team
            </label>
            <input
              type="number"
              min={1}
              max={180}
              value={minutesPerTeam}
              onChange={(e) => setMinutesPerTeam(Number(e.target.value))}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Gap (Minutes)
            </label>
            <input
              type="number"
              min={0}
              max={60}
              value={gapMinutes}
              onChange={(e) => setGapMinutes(Number(e.target.value))}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
        </div>

        {/* Conflict-of-Interest Option */}
        <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/20">
          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              checked={avoidConflicts}
              onChange={(e) => setAvoidConflicts(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-indigo-600"
            />
            <div className="flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span className="text-xs font-bold text-slate-900 sm:text-sm dark:text-white">
                  Avoid assigning same Organization / College evaluator to teams
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Compares each team&apos;s <strong>{resolvedCompareField}</strong> against
                evaluators&apos; organization ({evaluatorsWithOrgCount}/{evaluators.length}{" "}
                evaluators set).{" "}
                <Link
                  href={`/admin/events/${eventId}/participants`}
                  className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Change compare field
                </Link>{" "}
                ·{" "}
                <Link
                  href={`/admin/events/${eventId}/evaluators`}
                  className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Edit evaluator orgs
                </Link>
              </p>
            </div>
          </label>
        </div>

        <button
          type="button"
          onClick={handleGeneratePreview}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
        >
          <Sparkles className="h-4 w-4" />
          Auto-Divide Round {selectedRound} Teams &amp; Preview Slots
        </button>
      </section>

      {/* Draft Preview Before Confirmation */}
      {draftSlots.length > 0 && (
        <section className="space-y-4 rounded-2xl border-2 border-indigo-400 bg-indigo-50/40 p-5 dark:border-indigo-700 dark:bg-indigo-950/20">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Preview Round {selectedRound} Distribution
                </h3>
                {avoidConflicts && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      draftConflictCount === 0
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300"
                        : "bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300"
                    }`}
                  >
                    {draftConflictCount === 0 ? (
                      <>
                        <ShieldCheck className="h-3.5 w-3.5" />0 Org Conflicts
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="h-3.5 w-3.5" />
                        {draftConflictCount} Unavoidable/Manual Conflict(s)
                      </>
                    )}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Change any team&apos;s evaluator in the dropdown — times and conflict checks
                update automatically.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  exportScheduleRows(draftSlots, "csv", "slots-preview")
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <Download className="h-3.5 w-3.5" />
                Download CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  exportScheduleRows(draftSlots, "xlsx", "slots-preview")
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                Download Excel
              </button>
              <button
                type="button"
                onClick={handleConfirmSchedule}
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                {saving ? "Saving Slots..." : `Confirm Round ${selectedRound} Schedule`}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {evaluators.map((ev) => (
              <span
                key={ev.id}
                className="rounded-full border border-indigo-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700 dark:border-indigo-800 dark:bg-slate-900 dark:text-slate-200"
              >
                {ev.name}
                {ev.organization ? ` (${ev.organization})` : ""}:{" "}
                {evaluatorCountsInDraft.get(ev.id) ?? 0} teams
              </span>
            ))}
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5">Team &amp; {resolvedCompareField}</th>
                  <th className="px-4 py-2.5">Project</th>
                  <th className="px-4 py-2.5">Assigned Evaluator</th>
                  <th className="px-4 py-2.5">Time Slot</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {draftSlots.map((slot) => (
                  <tr
                    key={slot.team_id}
                    className={
                      slot.has_conflict
                        ? "bg-amber-50/70 dark:bg-amber-950/20"
                        : undefined
                    }
                  >
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {slot.team_name}
                      </div>
                      {slot.team_org && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {slot.team_org}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                      {slot.project_title}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={slot.evaluator_id}
                          onChange={(e) =>
                            handleReassignDraft(slot.team_id, e.target.value)
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        >
                          {evaluators.map((ev) => (
                            <option key={ev.id} value={ev.id}>
                              {ev.name}
                              {ev.organization ? ` (${ev.organization})` : ""}
                            </option>
                          ))}
                        </select>
                        {slot.has_conflict && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                            <AlertTriangle className="h-3 w-3" />
                            Same Org Conflict
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs">
                      {slot.slot_date} · {slot.start_time} – {slot.end_time}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Saved Schedule */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-bold text-slate-900 dark:text-white">
            Confirmed Round {selectedRound} Schedule ({savedSlotsForRound.length} slots)
          </h3>

          {savedSlotsForRound.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  exportScheduleRows(savedSlotsForRound, "csv", "team-slots")
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Download className="h-4 w-4" />
                Download Slots CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  exportScheduleRows(savedSlotsForRound, "xlsx", "team-slots")
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <FileSpreadsheet className="h-4 w-4" />
                Download Slots Excel (.xlsx)
              </button>
            </div>
          )}
        </div>

        {savedSlotsForRound.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
            No Round {selectedRound} slots confirmed yet.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-3">Team</th>
                  <th className="px-4 py-3">Evaluator</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Start</th>
                  <th className="px-4 py-3">End</th>
                  <th className="px-4 py-3 text-right">Save</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {savedSlotsForRound.map((slot) => {
                  const team = teamMap.get(slot.team_id);
                  const assignedEval = evaluatorMap.get(slot.evaluator_id);
                  const conflictInfo = team
                    ? hasTeamEvaluatorConflict(
                        team,
                        assignedEval,
                        event?.conflict_field_key ||
                          detectSuggestedCompareField(allTeams)
                      )
                    : { conflict: false, teamOrg: "", evaluatorOrg: "" };
                  return (
                    <tr
                      key={slot.id}
                      className={
                        conflictInfo.conflict
                          ? "bg-amber-50/60 dark:bg-amber-950/15"
                          : undefined
                      }
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {team?.team_name ?? "Team"}
                        </div>
                        {conflictInfo.teamOrg && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {conflictInfo.teamOrg}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={slot.evaluator_id}
                            onChange={(e) =>
                              setAllSavedSlots((prev) =>
                                prev.map((s) =>
                                  s.id === slot.id
                                    ? { ...s, evaluator_id: e.target.value }
                                    : s
                                )
                              )
                            }
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                          >
                            {evaluators.map((ev) => (
                              <option key={ev.id} value={ev.id}>
                                {ev.name}
                                {ev.organization ? ` (${ev.organization})` : ""}
                              </option>
                            ))}
                          </select>
                          {conflictInfo.conflict && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                              <AlertTriangle className="h-3 w-3" />
                              Same Org
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="date"
                          value={slot.slot_date}
                          onChange={(e) =>
                            setAllSavedSlots((prev) =>
                              prev.map((s) =>
                                s.id === slot.id
                                  ? { ...s, slot_date: e.target.value }
                                  : s
                              )
                            )
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="time"
                          value={slot.start_time.slice(0, 5)}
                          onChange={(e) =>
                            setAllSavedSlots((prev) =>
                              prev.map((s) =>
                                s.id === slot.id
                                  ? { ...s, start_time: e.target.value }
                                  : s
                              )
                            )
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="time"
                          value={slot.end_time.slice(0, 5)}
                          onChange={(e) =>
                            setAllSavedSlots((prev) =>
                              prev.map((s) =>
                                s.id === slot.id
                                  ? { ...s, end_time: e.target.value }
                                  : s
                              )
                            )
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSaveManualSlot(slot)}
                          disabled={updatingSlotId === slot.id}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-700"
                        >
                          <Save className="h-3.5 w-3.5" />
                          {updatingSlotId === slot.id ? "..." : "Save"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
