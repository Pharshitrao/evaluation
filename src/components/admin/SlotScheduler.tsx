"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Lock,
  MapPin,
  Save,
  ShieldCheck,
  Sparkles,
  Unlock,
  Video,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { downloadCsvFile } from "@/lib/export/csv";
import {
  detectSuggestedCompareField,
  getTeamCompareValue,
  hasTeamEvaluatorConflict,
} from "@/lib/scheduling/conflictCheck";
import {
  computeScheduleAudit,
  generateEvenDraftSlots,
  recalculateDraftSlotTimes,
  type DraftSlot,
  type GenerateSlotsOptions,
} from "@/lib/scheduling/autoAssign";
import type {
  BreakInterval,
  CompareRuleMode,
  EvaluatorScheduleRule,
  PanelTimingMode,
  ParsedAiSchedulePlan,
} from "@/lib/scheduling/scheduleTypes";
import { ScheduleOptionsPanel } from "@/components/admin/ScheduleOptionsPanel";
import {
  ErrorBanner,
  LoadingSpinner,
  SuccessBanner,
} from "@/components/ui/StatusBanner";
import type {
  EvaluationMode,
  EvaluatorProfile,
  HackathonEvent,
  Slot,
  Team,
} from "@/types/database";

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
  const [evaluationMode, setEvaluationMode] = useState<EvaluationMode>(
    initialEvent?.evaluation_mode ?? "offline"
  );
  const [savingEvalMode, setSavingEvalMode] = useState(false);

  const hasInitialGroups = (initialEvaluators ?? []).some((ev) =>
    Boolean((ev.panel_group ?? "").trim())
  );
  const [showAiAssistant, setShowAiAssistant] = useState(false);
  const [showBreaks, setShowBreaks] = useState(false);
  const [showCompareRule, setShowCompareRule] = useState(true);
  const [showEvaluatorRules, setShowEvaluatorRules] = useState(false);
  const [showMultiJudge, setShowMultiJudge] = useState(hasInitialGroups);

  const [breaks, setBreaks] = useState<BreakInterval[]>([]);
  const [autoBreakEvery, setAutoBreakEvery] = useState(0);
  const [autoBreakMinutes, setAutoBreakMinutes] = useState(10);
  const [cutoffTime, setCutoffTime] = useState("");
  const [compareRuleMode, setCompareRuleMode] = useState<CompareRuleMode>("avoid");
  const [judgesPerTeam, setJudgesPerTeam] = useState(1);
  const [panelTimingMode, setPanelTimingMode] = useState<PanelTimingMode>("together");
  const [useEvaluatorGroups, setUseEvaluatorGroups] = useState(hasInitialGroups);
  const [evaluatorRules, setEvaluatorRules] = useState<
    Record<string, EvaluatorScheduleRule>
  >(() => {
    const map: Record<string, EvaluatorScheduleRule> = {};
    for (const ev of initialEvaluators ?? []) {
      if (
        ev.panel_group ||
        ev.available_from ||
        ev.available_to ||
        ev.max_teams ||
        ev.specialty
      ) {
        map[ev.id] = {
          evaluatorId: ev.id,
          panelGroup: ev.panel_group ?? "",
          availableFrom: ev.available_from?.slice(0, 5) ?? "",
          availableTo: ev.available_to?.slice(0, 5) ?? "",
          maxTeams: ev.max_teams ?? null,
          preferredTracks: ev.specialty ?? "",
        };
      }
    }
    return map;
  });
  const [pinnedSlots, setPinnedSlots] = useState<
    Array<{ team_id: string; evaluator_id: string }>
  >([]);
  const [savingDefaults, setSavingDefaults] = useState(false);
  const [draftEvalFilter, setDraftEvalFilter] = useState("all");
  const [savedEvalFilter, setSavedEvalFilter] = useState("all");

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

  const availableTracks = useMemo(() => {
    const set = new Set<string>();
    const fieldKey =
      event?.conflict_field_key || detectSuggestedCompareField(allTeams);
    for (const t of allTeams) {
      const val = getTeamCompareValue(t, fieldKey);
      if (val) set.add(val);
      const trackRaw = t.extra_details?.["TRACK CHOICE"] ?? t.extra_details?.Track;
      if (trackRaw) set.add(String(trackRaw).trim());
    }
    return Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b));
  }, [allTeams, event?.conflict_field_key]);

  const activeScheduleOptions = useMemo<GenerateSlotsOptions>(
    () => ({
      breaks: showBreaks ? breaks : [],
      autoBreakEvery: showBreaks ? autoBreakEvery : 0,
      autoBreakMinutes: showBreaks ? autoBreakMinutes : 0,
      cutoffTime: showBreaks ? cutoffTime : "",
      compareRuleMode: showCompareRule ? compareRuleMode : "off",
      conflictFieldKey:
        event?.conflict_field_key || detectSuggestedCompareField(allTeams),
      judgesPerTeam: showMultiJudge ? judgesPerTeam : 1,
      panelTimingMode: showMultiJudge ? panelTimingMode : "staggered",
      useEvaluatorGroups: showMultiJudge && useEvaluatorGroups,
      evaluatorRules,
      pinnedAssignments: pinnedSlots,
    }),
    [
      allTeams,
      autoBreakEvery,
      autoBreakMinutes,
      breaks,
      compareRuleMode,
      cutoffTime,
      evaluatorRules,
      event?.conflict_field_key,
      judgesPerTeam,
      panelTimingMode,
      pinnedSlots,
      showBreaks,
      showCompareRule,
      showMultiJudge,
      useEvaluatorGroups,
    ]
  );

  const draftAudit = useMemo(
    () => computeScheduleAudit(draftSlots, activeScheduleOptions),
    [activeScheduleOptions, draftSlots]
  );

  const filteredDraftSlots = useMemo(
    () =>
      draftEvalFilter === "all"
        ? draftSlots
        : draftSlots.filter((s) => s.evaluator_id === draftEvalFilter),
    [draftEvalFilter, draftSlots]
  );

  const filteredSavedSlots = useMemo(
    () =>
      savedEvalFilter === "all"
        ? savedSlotsForRound
        : savedSlotsForRound.filter((s) => s.evaluator_id === savedEvalFilter),
    [savedEvalFilter, savedSlotsForRound]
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
        "Panel / Group",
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
        const panelGroup =
          evaluatorRules[slot.evaluator_id]?.panelGroup ??
          evaluator?.panel_group ??
          "";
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
          panelGroup,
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
      evaluatorRules,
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
      activeScheduleOptions
    );
    setDraftSlots(generated);
  };

  const handleApplyAiPlan = (plan: ParsedAiSchedulePlan) => {
    if (plan.startTime) setStartTime(plan.startTime);
    if (plan.minutesPerTeam) setMinutesPerTeam(plan.minutesPerTeam);
    if (plan.gapMinutes !== undefined) setGapMinutes(plan.gapMinutes);
    if (plan.cutoffTime) {
      setShowBreaks(true);
      setCutoffTime(plan.cutoffTime);
    }
    if (plan.breaks && plan.breaks.length > 0) {
      setShowBreaks(true);
      setBreaks(plan.breaks);
    }
    if (plan.autoBreakEvery && plan.autoBreakMinutes) {
      setShowBreaks(true);
      setAutoBreakEvery(plan.autoBreakEvery);
      setAutoBreakMinutes(plan.autoBreakMinutes);
    }
    if (plan.compareRuleMode) {
      setShowCompareRule(true);
      setCompareRuleMode(plan.compareRuleMode);
    }
    if (plan.judgesPerTeam && plan.judgesPerTeam > 1) {
      setShowMultiJudge(true);
      setJudgesPerTeam(plan.judgesPerTeam);
    }
    if (plan.evaluatorUpdates && plan.evaluatorUpdates.length > 0) {
      setShowEvaluatorRules(true);
      setEvaluatorRules((prev) => {
        const next = { ...prev };
        for (const u of plan.evaluatorUpdates ?? []) {
          next[u.evaluatorId] = {
            ...(next[u.evaluatorId] ?? {}),
            ...(u.availableFrom ? { availableFrom: u.availableFrom } : {}),
            ...(u.availableTo ? { availableTo: u.availableTo } : {}),
            ...(u.maxTeams !== undefined ? { maxTeams: u.maxTeams } : {}),
            ...(u.preferredTracks ? { preferredTracks: u.preferredTracks } : {}),
            evaluatorId: u.evaluatorId,
          };
        }
        return next;
      });
    }
    if (plan.teamLocks && plan.teamLocks.length > 0) {
      setPinnedSlots((prev) => {
        const merged = [...prev];
        for (const lock of plan.teamLocks ?? []) {
          if (
            !merged.some(
              (p) => p.team_id === lock.teamId && p.evaluator_id === lock.evaluatorId
            )
          ) {
            merged.push({ team_id: lock.teamId, evaluator_id: lock.evaluatorId });
          }
        }
        return merged;
      });
    }
  };

  const handleSaveEvaluatorDefaults = async () => {
    setSavingDefaults(true);
    setError(null);
    setSuccess(null);
    try {
      await Promise.all(
        evaluators.map(async (ev) => {
          const rule = evaluatorRules[ev.id];
          if (!rule) return;
          const res = await fetch("/api/admin/evaluators", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: ev.id,
              name: ev.name,
              organization: ev.organization ?? "",
              panelGroup: rule.panelGroup ?? ev.panel_group ?? "",
              meetingLink: ev.meeting_link,
              specialty: rule.preferredTracks ?? "",
              availableFrom: rule.availableFrom ?? "",
              availableTo: rule.availableTo ?? "",
              maxTeams: rule.maxTeams ?? null,
            }),
          });
          if (!res.ok) {
            const d = await res.json();
            throw new Error(d.error ?? "Failed to save defaults.");
          }
        })
      );
      setSuccess("Saved evaluator panel groups, availability & track defaults!");
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} (Make sure supabase/10_evaluator_groups.sql is run if saving panel groups or availability columns.)`
          : "Could not save defaults."
      );
    } finally {
      setSavingDefaults(false);
    }
  };

  const handleTogglePin = (teamId: string, evaluatorId: string) => {
    setPinnedSlots((prev) => {
      const exists = prev.some(
        (p) => p.team_id === teamId && p.evaluator_id === evaluatorId
      );
      const nextPins = exists
        ? prev.filter(
            (p) => !(p.team_id === teamId && p.evaluator_id === evaluatorId)
          )
        : [...prev, { team_id: teamId, evaluator_id: evaluatorId }];

      setDraftSlots((current) =>
        current.map((s) =>
          s.team_id === teamId && s.evaluator_id === evaluatorId
            ? { ...s, locked: !exists }
            : s
        )
      );
      return nextPins;
    });
  };

  const handleReassignDraft = (
    teamId: string,
    oldEvaluatorId: string,
    newEvaluatorId: string
  ) => {
    const assignments = draftSlots
      .map((slot) => {
        const team = teamMap.get(slot.team_id);
        if (!team) return null;
        return {
          team,
          evaluator_id:
            slot.team_id === teamId && slot.evaluator_id === oldEvaluatorId
              ? newEvaluatorId
              : slot.evaluator_id,
          locked: slot.locked,
        };
      })
      .filter(
        (x): x is { team: Team; evaluator_id: string; locked: boolean | undefined } =>
          x !== null
      );

    setDraftSlots(
      recalculateDraftSlotTimes(
        assignments,
        evaluators,
        slotDate,
        startTime,
        minutesPerTeam,
        gapMinutes,
        activeScheduleOptions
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

    const teamPanelMeetMap = new Map<string, string>();
    if (evaluationMode === "online" && showMultiJudge && panelTimingMode === "together") {
      for (const s of draftSlots) {
        if (!teamPanelMeetMap.has(s.team_id)) {
          const link = (evaluatorMap.get(s.evaluator_id)?.meeting_link ?? "").trim();
          if (link) teamPanelMeetMap.set(s.team_id, link);
        }
      }
    }

    const payload = draftSlots.map((slot) => ({
      event_id: eventId,
      round_number: selectedRound,
      team_id: slot.team_id,
      evaluator_id: slot.evaluator_id,
      slot_date: slot.slot_date,
      start_time: slot.start_time,
      end_time: slot.end_time,
      meeting_link:
        evaluationMode === "online"
          ? evaluatorMap.get(slot.evaluator_id)?.meeting_link ||
            teamPanelMeetMap.get(slot.team_id) ||
            ""
          : "",
      sort_order: slot.sort_order,
    }));

    let { error: insertErr } = await supabase.from("slots").insert(payload);

    if (insertErr && /meeting_link/i.test(insertErr.message)) {
      const fallbackPayload = payload.map((item) => {
        const copy = { ...item };
        delete (copy as { meeting_link?: string }).meeting_link;
        return copy;
      });
      const retry = await supabase.from("slots").insert(fallbackPayload);
      insertErr = retry.error;
    }

    if (insertErr) {
      setError(
        insertErr.message.includes("slots_event_round_team_key") ||
          insertErr.message.includes("slots_event_id_team_id_key")
          ? "To confirm multi-judge / 3-evaluator panel slots for the same team, run supabase/10_evaluator_groups.sql in Supabase SQL Editor first."
          : insertErr.message
      );
    } else {
      const countsByTeam = new Map<string, number>();
      for (const s of draftSlots) {
        countsByTeam.set(s.team_id, (countsByTeam.get(s.team_id) ?? 0) + 1);
      }
      const maxTeamJudges = Math.max(1, ...Array.from(countsByTeam.values()));
      const activeJudgesPerTeam = showMultiJudge ? maxTeamJudges : 1;
      await supabase
        .from("event_rounds")
        .update({ judges_per_team: activeJudgesPerTeam })
        .eq("event_id", eventId)
        .eq("round_number", selectedRound);

      setDraftSlots([]);
      setPinnedSlots([]);
      setSuccess(
        `Confirmed and saved ${payload.length} Round ${selectedRound} judging slots!`
      );
      await loadData();
    }
    setSaving(false);
  };

  const handleToggleEvaluationMode = async (mode: EvaluationMode) => {
    setEvaluationMode(mode);
    setSavingEvalMode(true);
    setError(null);

    const supabase = createClient();
    const { error: updateErr } = await supabase
      .from("events")
      .update({ evaluation_mode: mode })
      .eq("id", eventId);

    if (updateErr) {
      if (/evaluation_mode/i.test(updateErr.message)) {
        setError(
          "Run supabase/09_evaluation_mode.sql in Supabase SQL Editor to save Online (Google Meet) vs Offline mode."
        );
      } else {
        setError(updateErr.message);
      }
    } else {
      setEvent((prev) => (prev ? { ...prev, evaluation_mode: mode } : prev));
      setSuccess(
        mode === "online"
          ? "Switched to Online Evaluation — Google Meet links are now enabled for slots and evaluators."
          : "Switched to Offline (In-Person) Evaluation."
      );
    }
    setSavingEvalMode(false);
  };

  const handleSaveManualSlot = async (slot: Slot) => {
    setUpdatingSlotId(slot.id);
    setError(null);
    setSuccess(null);

    const supabase = createClient();
    let { error: updateErr } = await supabase
      .from("slots")
      .update({
        evaluator_id: slot.evaluator_id,
        slot_date: slot.slot_date,
        start_time: slot.start_time,
        end_time: slot.end_time,
        meeting_link: slot.meeting_link ?? "",
      })
      .eq("id", slot.id);

    if (updateErr && /meeting_link/i.test(updateErr.message)) {
      const retry = await supabase
        .from("slots")
        .update({
          evaluator_id: slot.evaluator_id,
          slot_date: slot.slot_date,
          start_time: slot.start_time,
          end_time: slot.end_time,
        })
        .eq("id", slot.id);
      updateErr = retry.error;
    }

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

      <div className="flex flex-wrap items-start justify-between gap-4">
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

        {/* Online vs Offline Evaluation Mode Switch */}
        <div className="flex flex-col items-start gap-1 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <span className="px-1 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Evaluation Mode
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={savingEvalMode}
              onClick={() => handleToggleEvaluationMode("offline")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                evaluationMode === "offline"
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <MapPin className="h-3.5 w-3.5" />
              Offline
            </button>
            <button
              type="button"
              disabled={savingEvalMode}
              onClick={() => handleToggleEvaluationMode("online")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                evaluationMode === "online"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <Video className="h-3.5 w-3.5" />
              Online (Google Meet)
            </button>
          </div>
        </div>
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

        {/* Optional Add-On Controls (AI Assistant, Breaks, Conflict/Track Rules, Judge Windows, Multi-Judge) */}
        <ScheduleOptionsPanel
          eventId={eventId}
          evaluators={evaluators}
          resolvedCompareField={resolvedCompareField}
          availableTracks={availableTracks}
          teamsPayload={qualifiedTeams.map((t) => ({
            id: t.id,
            team_name: t.team_name,
          }))}
          showAiAssistant={showAiAssistant}
          setShowAiAssistant={setShowAiAssistant}
          showBreaks={showBreaks}
          setShowBreaks={setShowBreaks}
          showCompareRule={showCompareRule}
          setShowCompareRule={setShowCompareRule}
          showEvaluatorRules={showEvaluatorRules}
          setShowEvaluatorRules={setShowEvaluatorRules}
          showMultiJudge={showMultiJudge}
          setShowMultiJudge={setShowMultiJudge}
          breaks={breaks}
          setBreaks={setBreaks}
          autoBreakEvery={autoBreakEvery}
          setAutoBreakEvery={setAutoBreakEvery}
          autoBreakMinutes={autoBreakMinutes}
          setAutoBreakMinutes={setAutoBreakMinutes}
          cutoffTime={cutoffTime}
          setCutoffTime={setCutoffTime}
          compareRuleMode={compareRuleMode}
          setCompareRuleMode={setCompareRuleMode}
          judgesPerTeam={judgesPerTeam}
          setJudgesPerTeam={setJudgesPerTeam}
          panelTimingMode={panelTimingMode}
          setPanelTimingMode={setPanelTimingMode}
          useEvaluatorGroups={useEvaluatorGroups}
          setUseEvaluatorGroups={setUseEvaluatorGroups}
          evaluatorRules={evaluatorRules}
          setEvaluatorRules={setEvaluatorRules}
          onApplyAiPlan={handleApplyAiPlan}
          onSaveEvaluatorDefaults={handleSaveEvaluatorDefaults}
          savingDefaults={savingDefaults}
        />

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleGeneratePreview}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
          >
            <Sparkles className="h-4 w-4" />
            Auto-Divide Round {selectedRound} Teams &amp; Preview Slots
          </button>
          {pinnedSlots.length > 0 && (
            <button
              type="button"
              onClick={() => setPinnedSlots([])}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
            >
              Clear {pinnedSlots.length} Pinned Slot(s)
            </button>
          )}
        </div>
      </section>

      {/* Draft Preview Before Confirmation */}
      {draftSlots.length > 0 && (
        <section className="space-y-4 rounded-2xl border-2 border-indigo-400 bg-indigo-50/40 p-5 dark:border-indigo-700 dark:bg-indigo-950/20">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Preview Round {selectedRound} Distribution ({draftAudit.totalSlots} slots
                  · ends {draftAudit.finishTime})
                </h3>
                {showCompareRule && compareRuleMode !== "off" && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      draftAudit.conflictCount === 0
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300"
                        : "bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300"
                    }`}
                  >
                    {draftAudit.conflictCount === 0 ? (
                      <>
                        <ShieldCheck className="h-3.5 w-3.5" />0 Rule Conflicts
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="h-3.5 w-3.5" />
                        {draftAudit.conflictCount} Conflict(s)
                      </>
                    )}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Change any evaluator in the dropdown or Pin a row before regenerating —
                times, breaks, and warnings recalculate automatically.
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

          {draftAudit.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              {draftAudit.warnings.map((w) => (
                <div key={w} className="flex items-center gap-1.5 font-medium">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  {w}
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {evaluators.map((ev) => (
                <span
                  key={ev.id}
                  className="rounded-full border border-indigo-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700 dark:border-indigo-800 dark:bg-slate-900 dark:text-slate-200"
                >
                  {ev.name}
                  {ev.organization ? ` (${ev.organization})` : ""}:{" "}
                  {evaluatorCountsInDraft.get(ev.id) ?? 0} slots
                </span>
              ))}
            </div>

            {evaluators.length > 1 && (
              <select
                value={draftEvalFilter}
                onChange={(e) => setDraftEvalFilter(e.target.value)}
                aria-label="Filter draft preview by evaluator"
                className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="all">Filter: All Evaluators</option>
                {evaluators.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2.5 text-center">Pin</th>
                  <th className="px-4 py-2.5">Team &amp; {resolvedCompareField}</th>
                  <th className="px-4 py-2.5">Project</th>
                  <th className="px-4 py-2.5">Assigned Evaluator</th>
                  <th className="px-4 py-2.5">Time Slot</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredDraftSlots.map((slot) => {
                  const hasAnyWarn = slot.has_conflict || slot.warnings.length > 0;
                  return (
                    <tr
                      key={`${slot.team_id}-${slot.evaluator_id}`}
                      className={
                        hasAnyWarn
                          ? "bg-amber-50/70 dark:bg-amber-950/20"
                          : undefined
                      }
                    >
                      <td className="px-3 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            handleTogglePin(slot.team_id, slot.evaluator_id)
                          }
                          title={
                            slot.locked
                              ? "Pinned (unlock slot)"
                              : "Pin slot when regenerating"
                          }
                          className={`rounded-lg p-1.5 transition ${
                            slot.locked
                              ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
                              : "text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                          }`}
                        >
                          {slot.locked ? (
                            <Lock className="h-3.5 w-3.5" />
                          ) : (
                            <Unlock className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </td>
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
                              handleReassignDraft(
                                slot.team_id,
                                slot.evaluator_id,
                                e.target.value
                              )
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
                          {slot.panel_group && (
                            <span className="inline-flex items-center rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-800 dark:bg-purple-950/70 dark:text-purple-300">
                              {slot.panel_group}
                            </span>
                          )}
                          {slot.warnings.map((w) => (
                            <span
                              key={w}
                              className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300"
                            >
                              <AlertTriangle className="h-3 w-3" />
                              {w}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs">
                        {slot.slot_date} · {slot.start_time} – {slot.end_time}
                      </td>
                    </tr>
                  );
                })}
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
            <div className="flex flex-wrap items-center gap-2">
              {evaluators.length > 1 && (
                <select
                  value={savedEvalFilter}
                  onChange={(e) => setSavedEvalFilter(e.target.value)}
                  aria-label="Filter confirmed slots by evaluator"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="all">All Evaluators</option>
                  {evaluators.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name}
                    </option>
                  ))}
                </select>
              )}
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
                  {evaluationMode === "online" && (
                    <th className="px-4 py-3">Google Meet</th>
                  )}
                  <th className="px-4 py-3 text-right">Save</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredSavedSlots.map((slot) => {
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
                          {assignedEval?.panel_group && (
                            <span className="inline-flex items-center rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-800 dark:bg-purple-950/70 dark:text-purple-300">
                              {assignedEval.panel_group}
                            </span>
                          )}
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
                      {evaluationMode === "online" && (
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="url"
                              value={
                                slot.meeting_link ?? assignedEval?.meeting_link ?? ""
                              }
                              onChange={(e) =>
                                setAllSavedSlots((prev) =>
                                  prev.map((s) =>
                                    s.id === slot.id
                                      ? { ...s, meeting_link: e.target.value }
                                      : s
                                  )
                                )
                              }
                              placeholder="https://meet.google.com/..."
                              className="w-40 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                            />
                            {(slot.meeting_link || assignedEval?.meeting_link) ? (
                              <a
                                href={slot.meeting_link || assignedEval?.meeting_link}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Open Google Meet"
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300"
                              >
                                <Video className="h-3 w-3" />
                                Join
                              </a>
                            ) : (
                              <a
                                href="https://meet.google.com/new"
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Create new Google Meet"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                              >
                                <ExternalLink className="h-3 w-3" />
                                New
                              </a>
                            )}
                          </div>
                        </td>
                      )}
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
