import {
  getTeamCompareValue,
  hasTeamEvaluatorConflict,
  organizationsMatch,
  teamMatchesKeywords,
} from "@/lib/scheduling/conflictCheck";
import type {
  CompareRuleMode,
  EvaluatorScheduleRule,
  ScheduleOptionsConfig,
} from "@/lib/scheduling/scheduleTypes";
import type { EvaluatorProfile, Team } from "@/types/database";

export interface DraftSlot {
  team_id: string;
  team_name: string;
  project_title: string;
  evaluator_id: string;
  slot_date: string;
  start_time: string;
  end_time: string;
  sort_order: number;
  team_org: string;
  evaluator_org: string;
  panel_group?: string;
  has_conflict: boolean;
  warnings: string[];
  locked?: boolean;
}

export interface GenerateSlotsOptions extends ScheduleOptionsConfig {
  /** Backward-compatible shorthand (mapped to compareRuleMode = 'avoid' | 'off') */
  avoidConflicts?: boolean;
}

export interface ScheduleAuditSummary {
  totalSlots: number;
  finishTime: string;
  conflictCount: number;
  windowWarningCount: number;
  warnings: string[];
}

function parseTimeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr) || 0;
  const m = Number(mStr) || 0;
  return h * 60 + m;
}

function formatMinutesToTime(totalMinutes: number): string {
  const wrapped = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

interface TimeSpan {
  start: number;
  end: number;
}

function parseBreakSpans(options?: ScheduleOptionsConfig): TimeSpan[] {
  return (options?.breaks ?? [])
    .map((b) => ({
      start: parseTimeToMinutes(b.start),
      end: parseTimeToMinutes(b.end),
    }))
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start - b.start);
}

function resolveCompareMode(options?: GenerateSlotsOptions): CompareRuleMode {
  if (options?.compareRuleMode) return options.compareRuleMode;
  if (options?.avoidConflicts === false) return "off";
  return "avoid";
}

function findNextValidSlot(
  initialCursorMin: number,
  duration: number,
  breakSpans: TimeSpan[],
  teamBusySpans: TimeSpan[],
  gapAfterBusy: number
): TimeSpan {
  let cursor = initialCursorMin;

  for (let guard = 0; guard < 80; guard += 1) {
    let adjusted = false;

    for (const br of breakSpans) {
      if (cursor < br.end && cursor + duration > br.start) {
        cursor = br.end;
        adjusted = true;
        break;
      }
    }
    if (adjusted) continue;

    for (const busy of teamBusySpans) {
      if (cursor < busy.end && cursor + duration > busy.start) {
        cursor = busy.end + Math.min(gapAfterBusy, 2);
        adjusted = true;
        break;
      }
    }
    if (!adjusted) break;
  }

  return { start: cursor, end: cursor + duration };
}

function getEffectiveEvaluatorRule(
  evaluator: EvaluatorProfile,
  options?: ScheduleOptionsConfig
): EvaluatorScheduleRule {
  const override = options?.evaluatorRules?.[evaluator.id];
  return {
    evaluatorId: evaluator.id,
    panelGroup: (override?.panelGroup ?? evaluator.panel_group ?? "").trim(),
    availableFrom:
      override?.availableFrom ??
      (evaluator.available_from ? evaluator.available_from.slice(0, 5) : ""),
    availableTo:
      override?.availableTo ??
      (evaluator.available_to ? evaluator.available_to.slice(0, 5) : ""),
    maxTeams:
      override?.maxTeams !== undefined ? override.maxTeams : evaluator.max_teams ?? null,
    preferredTracks: override?.preferredTracks ?? evaluator.specialty ?? "",
  };
}

/**
 * Recalculates sequential start/end times per evaluator, applying breaks, availability, and non-overlapping team checks.
 */
export function recalculateDraftSlotTimes(
  assignments: Array<{ team: Team; evaluator_id: string; locked?: boolean }>,
  evaluators: EvaluatorProfile[],
  slotDate: string,
  startTime: string,
  minutesPerTeam: number,
  gapMinutes: number,
  conflictFieldKeyOrOptions?: string | GenerateSlotsOptions
): DraftSlot[] {
  const options: GenerateSlotsOptions =
    typeof conflictFieldKeyOrOptions === "string"
      ? { conflictFieldKey: conflictFieldKeyOrOptions }
      : conflictFieldKeyOrOptions ?? {};

  const baseStart = parseTimeToMinutes(startTime);
  const duration = Math.max(1, minutesPerTeam);
  const gap = Math.max(0, gapMinutes);
  const breakSpans = parseBreakSpans(options);
  const autoBreakEvery = Math.max(0, Number(options.autoBreakEvery) || 0);
  const autoBreakMinutes = Math.max(0, Number(options.autoBreakMinutes) || 0);
  const cutoffMin = options.cutoffTime
    ? parseTimeToMinutes(options.cutoffTime)
    : null;
  const compareMode = resolveCompareMode(options);
  const conflictFieldKey = options.conflictFieldKey;
  const panelTogether = options.panelTimingMode === "together";

  const evaluatorMap = new Map(evaluators.map((ev) => [ev.id, ev]));
  const perEvaluatorOrder = new Map<string, number>();
  const perEvaluatorCursor = new Map<string, number>();
  const teamBusyWindows = new Map<string, TimeSpan[]>();

  for (const ev of evaluators) {
    perEvaluatorOrder.set(ev.id, 0);
    const rule = getEffectiveEvaluatorRule(ev, options);
    const availStart = rule.availableFrom
      ? Math.max(baseStart, parseTimeToMinutes(rule.availableFrom))
      : baseStart;
    perEvaluatorCursor.set(ev.id, availStart);
  }

  const buildDraftSlot = (
    team: Team,
    evaluator_id: string,
    locked: boolean | undefined,
    span: TimeSpan,
    idx: number
  ): DraftSlot => {
    const evaluator = evaluatorMap.get(evaluator_id);
    const rule = evaluator ? getEffectiveEvaluatorRule(evaluator, options) : null;
    const teamOrg = getTeamCompareValue(team, conflictFieldKey);
    const evaluatorOrg = (evaluator?.organization ?? "").trim();
    const { conflict: orgMatch } = hasTeamEvaluatorConflict(
      team,
      evaluator,
      conflictFieldKey
    );

    const warnings: string[] = [];
    let hasConflict = false;

    if (compareMode === "avoid" && orgMatch) {
      hasConflict = true;
      warnings.push(`Same ${conflictFieldKey || "Org"} conflict`);
    } else if (compareMode === "require") {
      const trackKeywords = rule?.preferredTracks || evaluatorOrg;
      if (
        teamOrg &&
        trackKeywords &&
        !organizationsMatch(teamOrg, trackKeywords) &&
        !teamMatchesKeywords(team, trackKeywords, conflictFieldKey)
      ) {
        hasConflict = true;
        warnings.push(`${conflictFieldKey || "Track"} mismatch`);
      }
    }

    if (rule?.availableTo) {
      const evEndMin = parseTimeToMinutes(rule.availableTo);
      if (span.end > evEndMin) {
        warnings.push(`Past judge limit (${rule.availableTo})`);
      }
    }
    if (cutoffMin !== null && span.end > cutoffMin) {
      warnings.push(`Past cutoff (${options.cutoffTime})`);
    }

    return {
      team_id: team.id,
      team_name: team.team_name,
      project_title: team.project_title,
      evaluator_id,
      slot_date: slotDate,
      start_time: formatMinutesToTime(span.start),
      end_time: formatMinutesToTime(span.end),
      sort_order: idx + 1,
      team_org: teamOrg,
      evaluator_org: evaluatorOrg,
      panel_group: rule?.panelGroup || "",
      has_conflict: hasConflict,
      warnings,
      locked,
    };
  };

  if (panelTogether) {
    // Group slots by team in order so every judge in a team's panel evaluates at the exact SAME time
    const teamOrderIds: string[] = [];
    const byTeam = new Map<
      string,
      Array<{ team: Team; evaluator_id: string; locked?: boolean }>
    >();
    for (const item of assignments) {
      if (!byTeam.has(item.team.id)) {
        teamOrderIds.push(item.team.id);
        byTeam.set(item.team.id, []);
      }
      byTeam.get(item.team.id)!.push(item);
    }

    const result: DraftSlot[] = [];
    for (const tId of teamOrderIds) {
      const teamGroup = byTeam.get(tId)!;
      let panelCursor = baseStart;
      for (const item of teamGroup) {
        const c = perEvaluatorCursor.get(item.evaluator_id) ?? baseStart;
        if (c > panelCursor) panelCursor = c;
      }

      const span = findNextValidSlot(panelCursor, duration, breakSpans, [], gap);

      for (const item of teamGroup) {
        const idx = perEvaluatorOrder.get(item.evaluator_id) ?? 0;
        perEvaluatorOrder.set(item.evaluator_id, idx + 1);
        const isAutoBreakAfterThis =
          autoBreakEvery > 0 &&
          autoBreakMinutes > 0 &&
          (idx + 1) % autoBreakEvery === 0;
        perEvaluatorCursor.set(
          item.evaluator_id,
          span.end + gap + (isAutoBreakAfterThis ? autoBreakMinutes : 0)
        );
        result.push(
          buildDraftSlot(item.team, item.evaluator_id, item.locked, span, idx)
        );
      }
    }
    return result;
  }

  return assignments.map(({ team, evaluator_id, locked }) => {
    const idx = perEvaluatorOrder.get(evaluator_id) ?? 0;
    perEvaluatorOrder.set(evaluator_id, idx + 1);

    const currentCursor = perEvaluatorCursor.get(evaluator_id) ?? baseStart;
    const busyForTeam = teamBusyWindows.get(team.id) ?? [];

    const span = findNextValidSlot(
      currentCursor,
      duration,
      breakSpans,
      busyForTeam,
      gap
    );

    busyForTeam.push(span);
    teamBusyWindows.set(team.id, busyForTeam);

    const isAutoBreakAfterThis =
      autoBreakEvery > 0 && autoBreakMinutes > 0 && (idx + 1) % autoBreakEvery === 0;
    perEvaluatorCursor.set(
      evaluator_id,
      span.end + gap + (isAutoBreakAfterThis ? autoBreakMinutes : 0)
    );

    return buildDraftSlot(team, evaluator_id, locked, span, idx);
  });
}

/**
 * Distributes teams across evaluators considering pinned slots, breaks, judge availability, caps, track/conflict rules, and multi-judge panels.
 */
export function generateEvenDraftSlots(
  teams: Team[],
  evaluators: EvaluatorProfile[],
  slotDate: string,
  startTime: string,
  minutesPerTeam: number,
  gapMinutes: number,
  options?: GenerateSlotsOptions
): DraftSlot[] {
  if (teams.length === 0 || evaluators.length === 0) return [];

  const compareMode = resolveCompareMode(options);
  const conflictFieldKey = options?.conflictFieldKey;
  const judgesPerTeam = Math.min(
    evaluators.length,
    Math.max(1, Math.floor(Number(options?.judgesPerTeam) || 1))
  );

  const duration = Math.max(1, minutesPerTeam);
  const gap = Math.max(0, gapMinutes);
  const baseStart = parseTimeToMinutes(startTime);
  const breakSpans = parseBreakSpans(options);

  const counts = new Map<string, number>();
  const predictedCursor = new Map<string, number>();
  const rulesByEval = new Map<string, EvaluatorScheduleRule>();
  for (const ev of evaluators) {
    counts.set(ev.id, 0);
    const r = getEffectiveEvaluatorRule(ev, options);
    rulesByEval.set(ev.id, r);
    const evStart = r.availableFrom
      ? Math.max(baseStart, parseTimeToMinutes(r.availableFrom))
      : baseStart;
    predictedCursor.set(ev.id, evStart);
  }

  const advanceClockEstimate = (evalId: string) => {
    const c = predictedCursor.get(evalId) ?? baseStart;
    const nextSpan = findNextValidSlot(c, duration, breakSpans, [], gap);
    predictedCursor.set(evalId, nextSpan.end + gap);
  };

  const teamById = new Map(teams.map((t) => [t.id, t]));
  const evalIdSet = new Set(evaluators.map((e) => e.id));

  // Track which evaluators each team has already been assigned in this round
  const teamAssignedEvalIds = new Map<string, Set<string>>();
  for (const t of teams) teamAssignedEvalIds.set(t.id, new Set());

  const assignments: Array<{ team: Team; evaluator_id: string; locked?: boolean }> = [];

  const scoreCandidate = (team: Team, ev: EvaluatorProfile): number => {
    const rule = rulesByEval.get(ev.id);
    const currentCount = counts.get(ev.id) ?? 0;
    let penalty = currentCount * 10;

    if (rule?.maxTeams && currentCount >= rule.maxTeams) {
      penalty += 5000;
    }

    if (rule?.availableTo) {
      const limitMin = parseTimeToMinutes(rule.availableTo);
      const estEnd = (predictedCursor.get(ev.id) ?? baseStart) + duration;
      if (estEnd > limitMin) {
        penalty += 4000;
      }
    }

    const { conflict, teamOrg } = hasTeamEvaluatorConflict(team, ev, conflictFieldKey);

    if (compareMode === "avoid" && conflict) {
      penalty += 2000;
    }

    const trackFilter = rule?.preferredTracks?.trim() || "";
    if (trackFilter) {
      const matchesTrack = teamMatchesKeywords(team, trackFilter, conflictFieldKey);
      penalty += matchesTrack ? -50 : 1500;
    } else if (compareMode === "require" && teamOrg) {
      const evOrg = (ev.organization ?? "").trim();
      if (evOrg && organizationsMatch(teamOrg, evOrg)) {
        penalty -= 50;
      } else {
        penalty += 1500;
      }
    }

    return penalty;
  };

  // Check if named Panel Groups should be used
  const panelMap = new Map<string, EvaluatorProfile[]>();
  let hasAnyNamedGroup = false;
  for (const ev of evaluators) {
    const g = (rulesByEval.get(ev.id)?.panelGroup ?? "").trim();
    if (g) {
      hasAnyNamedGroup = true;
      const list = panelMap.get(g) ?? [];
      list.push(ev);
      panelMap.set(g, list);
    } else {
      panelMap.set(`__solo__${ev.id}`, [ev]);
    }
  }

  // 1. Honor pinned / locked assignments first
  const maxPinsPerTeam =
    options?.useEvaluatorGroups && hasAnyNamedGroup
      ? evaluators.length
      : judgesPerTeam;
  for (const pin of options?.pinnedAssignments ?? []) {
    const team = teamById.get(pin.team_id);
    if (!team || !evalIdSet.has(pin.evaluator_id)) continue;
    const assigned = teamAssignedEvalIds.get(team.id)!;
    if (assigned.has(pin.evaluator_id)) continue;
    if (assigned.size >= maxPinsPerTeam) continue;

    assigned.add(pin.evaluator_id);
    counts.set(pin.evaluator_id, (counts.get(pin.evaluator_id) ?? 0) + 1);
    advanceClockEstimate(pin.evaluator_id);
    assignments.push({ team, evaluator_id: pin.evaluator_id, locked: true });
  }

  if (options?.useEvaluatorGroups && hasAnyNamedGroup) {
    // Distribute teams across configured Panel Groups (every evaluator in the chosen group gets the team)
    const panels = Array.from(panelMap.entries()).map(([key, members]) => ({
      key,
      members,
    }));
    const panelTeamCounts = new Map<string, number>(panels.map((p) => [p.key, 0]));

    const unscheduledTeams = teams.filter(
      (t) => (teamAssignedEvalIds.get(t.id)?.size ?? 0) === 0
    );

    const scorePanel = (
      team: Team,
      panel: { key: string; members: EvaluatorProfile[] }
    ) => {
      const usedCount = panelTeamCounts.get(panel.key) ?? 0;
      let total = usedCount * 20;
      let memberSum = 0;
      for (const m of panel.members) {
        memberSum += scoreCandidate(team, m);
      }
      total += memberSum / Math.max(1, panel.members.length);
      return total;
    };

    unscheduledTeams.sort((a, b) => {
      const aGood = panels.filter((p) => scorePanel(a, p) < 1000).length;
      const bGood = panels.filter((p) => scorePanel(b, p) < 1000).length;
      return aGood - bGood;
    });

    let panelTie = 0;
    for (const team of unscheduledTeams) {
      let bestPanel = panels[panelTie % panels.length];
      let bestScore = scorePanel(team, bestPanel);
      for (let offset = 1; offset < panels.length; offset += 1) {
        const cand = panels[(panelTie + offset) % panels.length];
        const s = scorePanel(team, cand);
        if (s < bestScore) {
          bestPanel = cand;
          bestScore = s;
        }
      }
      panelTie = (panelTie + 1) % panels.length;
      panelTeamCounts.set(bestPanel.key, (panelTeamCounts.get(bestPanel.key) ?? 0) + 1);

      const usedForTeam = teamAssignedEvalIds.get(team.id)!;
      for (const member of bestPanel.members) {
        if (usedForTeam.has(member.id)) continue;
        usedForTeam.add(member.id);
        counts.set(member.id, (counts.get(member.id) ?? 0) + 1);
        advanceClockEstimate(member.id);
        assignments.push({ team, evaluator_id: member.id });
      }
    }
  } else {
    // 2. Build remaining judge-slot demands and sort more constrained teams first
    const remainingDemands: Array<{ team: Team; slotOrdinal: number }> = [];
    for (const t of teams) {
      const alreadyCount = teamAssignedEvalIds.get(t.id)?.size ?? 0;
      for (let k = alreadyCount; k < judgesPerTeam; k += 1) {
        remainingDemands.push({ team: t, slotOrdinal: k });
      }
    }

    // Assign teams with fewest ideal candidates first
    remainingDemands.sort((a, b) => {
      const aGood = evaluators.filter((ev) => scoreCandidate(a.team, ev) < 1000).length;
      const bGood = evaluators.filter((ev) => scoreCandidate(b.team, ev) < 1000).length;
      return aGood - bGood;
    });

    let tieCursor = 0;

    for (const demand of remainingDemands) {
      const usedForTeam = teamAssignedEvalIds.get(demand.team.id)!;
      const candidates = evaluators.filter((ev) => !usedForTeam.has(ev.id));
      if (candidates.length === 0) continue;

      let best = candidates[tieCursor % candidates.length];
      let bestScore = scoreCandidate(demand.team, best);

      for (let offset = 1; offset < candidates.length; offset += 1) {
        const cand = candidates[(tieCursor + offset) % candidates.length];
        const candScore = scoreCandidate(demand.team, cand);
        if (candScore < bestScore) {
          best = cand;
          bestScore = candScore;
        }
      }

      tieCursor = (tieCursor + 1) % evaluators.length;
      usedForTeam.add(best.id);
      counts.set(best.id, (counts.get(best.id) ?? 0) + 1);
      advanceClockEstimate(best.id);
      assignments.push({ team: demand.team, evaluator_id: best.id });
    }
  }

  // Order cleanly by team order (preserving pinned order + multi-judge pairs near each other)
  const teamOrder = new Map(teams.map((t, i) => [t.id, i]));
  assignments.sort(
    (a, b) => (teamOrder.get(a.team.id) ?? 0) - (teamOrder.get(b.team.id) ?? 0)
  );

  return recalculateDraftSlotTimes(
    assignments,
    evaluators,
    slotDate,
    startTime,
    minutesPerTeam,
    gapMinutes,
    options
  );
}

/**
 * Computes a concise health summary (finish time, conflicts, cutoff/window overflows) for a generated schedule.
 */
export function computeScheduleAudit(
  slots: DraftSlot[],
  options?: GenerateSlotsOptions
): ScheduleAuditSummary {
  if (slots.length === 0) {
    return {
      totalSlots: 0,
      finishTime: "--:--",
      conflictCount: 0,
      windowWarningCount: 0,
      warnings: [],
    };
  }

  let latestEndMin = 0;
  let finishTime = slots[0].end_time;
  let conflictCount = 0;
  let windowWarningCount = 0;

  for (const s of slots) {
    const endMin = parseTimeToMinutes(s.end_time);
    if (endMin >= latestEndMin) {
      latestEndMin = endMin;
      finishTime = s.end_time;
    }
    if (s.has_conflict) conflictCount += 1;
    if (
      s.warnings.some(
        (w) => w.includes("Past cutoff") || w.includes("Past judge limit")
      )
    ) {
      windowWarningCount += 1;
    }
  }

  const warnings: string[] = [];
  if (conflictCount > 0) {
    warnings.push(
      `${conflictCount} slot(s) triggered an organization/track rule warning.`
    );
  }
  if (windowWarningCount > 0) {
    warnings.push(
      `${windowWarningCount} slot(s) extend past your cutoff time or judge availability window${
        options?.cutoffTime ? ` (${options.cutoffTime})` : ""
      }. Consider adding another judge or reducing minutes per team.`
    );
  }

  return {
    totalSlots: slots.length,
    finishTime,
    conflictCount,
    windowWarningCount,
    warnings,
  };
}
