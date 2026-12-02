"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { CalendarClock, Check, Download, FileSpreadsheet, Save, Sparkles } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { downloadCsvFile } from "@/lib/export/csv";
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
 * Admin slot scheduler: auto-divide teams evenly, edit preview before confirmation, download slot sheets, and update saved slots.
 */
export function SlotScheduler({ eventId }: { eventId: string }) {
  const [event, setEvent] = useState<HackathonEvent | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [evaluators, setEvaluators] = useState<EvaluatorProfile[]>([]);
  const [savedSlots, setSavedSlots] = useState<Slot[]>([]);
  const [draftSlots, setDraftSlots] = useState<DraftSlot[]>([]);

  const [slotDate, setSlotDate] = useState(new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState("10:00");
  const [minutesPerTeam, setMinutesPerTeam] = useState(10);
  const [gapMinutes, setGapMinutes] = useState(2);

  const [loading, setLoading] = useState(true);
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

    setTeams((teamsRes.data ?? []) as Team[]);
    setEvaluators((evalsRes.data ?? []) as EvaluatorProfile[]);
    setSavedSlots((slotsRes.data ?? []) as Slot[]);
    setLoading(false);
  }, [eventId]);

  useEffect(() => {
    let active = true;
    const supabase = createClient();

    Promise.all([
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
    ]).then(([eventRes, teamsRes, evalsRes, slotsRes]) => {
      if (!active) return;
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

      setTeams((teamsRes.data ?? []) as Team[]);
      setEvaluators((evalsRes.data ?? []) as EvaluatorProfile[]);
      setSavedSlots((slotsRes.data ?? []) as Slot[]);
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [eventId]);

  const teamMap = useMemo(
    () => new Map(teams.map((t) => [t.id, t])),
    [teams]
  );

  const evaluatorMap = useMemo(
    () => new Map(evaluators.map((ev) => [ev.id, ev])),
    [evaluators]
  );

  const exportScheduleRows = useCallback(
    (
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
        "Slot #",
        "Team Name",
        "Project",
        "Members",
        "Team Email",
        "Evaluator Name",
        "Evaluator Email",
        "Meeting Link",
        "Date",
        "Start Time",
        "End Time",
      ];

      const rows = source.map((slot, idx) => {
        const team = teamMap.get(slot.team_id);
        const evaluator = evaluatorMap.get(slot.evaluator_id);
        return [
          idx + 1,
          team?.team_name ?? "",
          team?.project_title ?? "",
          team?.members ?? "",
          team?.email ?? "",
          evaluator?.name ?? "",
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
        downloadCsvFile(`${baseSlug}-${suffix}.csv`, headers, rows);
      } else {
        const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, sheet, "Schedule");
        XLSX.writeFile(wb, `${baseSlug}-${suffix}.xlsx`);
      }
    },
    [evaluatorMap, event?.name, teamMap]
  );

  const handleGeneratePreview = () => {
    setError(null);
    setSuccess(null);

    if (teams.length === 0) {
      setError("Upload participant teams first before scheduling.");
      return;
    }
    if (evaluators.length === 0) {
      setError("Add at least one evaluator for this event before scheduling.");
      return;
    }

    const generated = generateEvenDraftSlots(
      teams,
      evaluators,
      slotDate,
      startTime,
      minutesPerTeam,
      gapMinutes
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
        gapMinutes
      )
    );
  };

  const handleConfirmSchedule = async () => {
    if (draftSlots.length === 0) return;

    if (savedSlots.length > 0) {
      const ok = window.confirm(
        "Confirming this schedule will replace the currently saved slots for this event. Continue?"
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
      .eq("event_id", eventId);

    if (delErr) {
      setError(delErr.message);
      setSaving(false);
      return;
    }

    const payload = draftSlots.map((slot) => ({
      event_id: eventId,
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
        `Confirmed and saved ${payload.length} judging slots! Use the Download buttons below to share the schedule with teams.`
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
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Slot Scheduler — {event?.name}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {teams.length} teams · {evaluators.length} evaluators. Generate an even
          split preview, edit before confirming, and download the slot timetable to
          notify teams.
        </p>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {/* Timing Controls */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
          <CalendarClock className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          Schedule Settings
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

        <button
          type="button"
          onClick={handleGeneratePreview}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
        >
          <Sparkles className="h-4 w-4" />
          Auto-Divide Teams &amp; Preview Slots
        </button>
      </section>

      {/* Draft Preview Before Confirmation */}
      {draftSlots.length > 0 && (
        <section className="space-y-4 rounded-2xl border-2 border-indigo-400 bg-indigo-50/40 p-5 dark:border-indigo-700 dark:bg-indigo-950/20">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Preview Distribution (Edit Before Confirming)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Change any team&apos;s evaluator in the dropdown — times update automatically.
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
                {saving ? "Saving Slots..." : "Confirm & Save Schedule"}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {evaluators.map((ev) => (
              <span
                key={ev.id}
                className="rounded-full border border-indigo-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700 dark:border-indigo-800 dark:bg-slate-900 dark:text-slate-200"
              >
                {ev.name}: {evaluatorCountsInDraft.get(ev.id) ?? 0} teams
              </span>
            ))}
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5">Team</th>
                  <th className="px-4 py-2.5">Project</th>
                  <th className="px-4 py-2.5">Assigned Evaluator</th>
                  <th className="px-4 py-2.5">Time Slot</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {draftSlots.map((slot) => (
                  <tr key={slot.team_id}>
                    <td className="px-4 py-2.5 font-semibold">{slot.team_name}</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                      {slot.project_title}
                    </td>
                    <td className="px-4 py-2.5">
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
                          </option>
                        ))}
                      </select>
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
            Confirmed Schedule ({savedSlots.length} slots)
          </h3>

          {savedSlots.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  exportScheduleRows(savedSlots, "csv", "team-slots")
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Download className="h-4 w-4" />
                Download Slots CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  exportScheduleRows(savedSlots, "xlsx", "team-slots")
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <FileSpreadsheet className="h-4 w-4" />
                Download Slots Excel (.xlsx)
              </button>
            </div>
          )}
        </div>

        {savedSlots.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
            No slots confirmed yet. Click &quot;Auto-Divide Teams &amp; Preview Slots&quot; above.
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
                {savedSlots.map((slot) => {
                  const team = teamMap.get(slot.team_id);
                  return (
                    <tr key={slot.id}>
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                        {team?.team_name ?? "Team"}
                      </td>
                      <td className="px-4 py-3">
                        <select
                          value={slot.evaluator_id}
                          onChange={(e) =>
                            setSavedSlots((prev) =>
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
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="date"
                          value={slot.slot_date}
                          onChange={(e) =>
                            setSavedSlots((prev) =>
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
                            setSavedSlots((prev) =>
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
                            setSavedSlots((prev) =>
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
