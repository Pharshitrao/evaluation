import { hasTeamEvaluatorConflict } from "@/lib/scheduling/conflictCheck";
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
  has_conflict: boolean;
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

/**
 * Recalculates sequential back-to-back start/end times per evaluator for draft slots.
 */
export function recalculateDraftSlotTimes(
  assignments: Array<{ team: Team; evaluator_id: string }>,
  evaluators: EvaluatorProfile[],
  slotDate: string,
  startTime: string,
  minutesPerTeam: number,
  gapMinutes: number,
  conflictFieldKey?: string
): DraftSlot[] {
  const baseStart = parseTimeToMinutes(startTime);
  const duration = Math.max(1, minutesPerTeam);
  const gap = Math.max(0, gapMinutes);

  const evaluatorMap = new Map(evaluators.map((ev) => [ev.id, ev]));
  const perEvaluatorOrder = new Map<string, number>();
  for (const ev of evaluators) {
    perEvaluatorOrder.set(ev.id, 0);
  }

  return assignments.map(({ team, evaluator_id }) => {
    const idx = perEvaluatorOrder.get(evaluator_id) ?? 0;
    perEvaluatorOrder.set(evaluator_id, idx + 1);

    const slotStartMin = baseStart + idx * (duration + gap);
    const slotEndMin = slotStartMin + duration;

    const { conflict, teamOrg, evaluatorOrg } = hasTeamEvaluatorConflict(
      team,
      evaluatorMap.get(evaluator_id),
      conflictFieldKey
    );

    return {
      team_id: team.id,
      team_name: team.team_name,
      project_title: team.project_title,
      evaluator_id,
      slot_date: slotDate,
      start_time: formatMinutesToTime(slotStartMin),
      end_time: formatMinutesToTime(slotEndMin),
      sort_order: idx + 1,
      team_org: teamOrg,
      evaluator_org: evaluatorOrg,
      has_conflict: conflict,
    };
  });
}

/**
 * Evenly distributes teams across evaluators, skipping same-org/college evaluators when avoidConflicts is true.
 */
export function generateEvenDraftSlots(
  teams: Team[],
  evaluators: EvaluatorProfile[],
  slotDate: string,
  startTime: string,
  minutesPerTeam: number,
  gapMinutes: number,
  options?: {
    avoidConflicts?: boolean;
    conflictFieldKey?: string;
  }
): DraftSlot[] {
  if (teams.length === 0 || evaluators.length === 0) return [];

  const avoidConflicts = options?.avoidConflicts ?? true;
  const conflictFieldKey = options?.conflictFieldKey;

  if (!avoidConflicts) {
    const assignments = teams.map((team, idx) => ({
      team,
      evaluator_id: evaluators[idx % evaluators.length].id,
    }));

    return recalculateDraftSlotTimes(
      assignments,
      evaluators,
      slotDate,
      startTime,
      minutesPerTeam,
      gapMinutes,
      conflictFieldKey
    );
  }

  // Assign teams with fewest eligible non-conflicting evaluators first so constrained teams don't collide at the end
  const counts = new Map<string, number>();
  for (const ev of evaluators) counts.set(ev.id, 0);

  const teamEligibleMeta = teams.map((team, originalIndex) => {
    const nonConflicting = evaluators.filter(
      (ev) => !hasTeamEvaluatorConflict(team, ev, conflictFieldKey).conflict
    );
    return { team, originalIndex, nonConflicting };
  });

  teamEligibleMeta.sort(
    (a, b) =>
      a.nonConflicting.length - b.nonConflicting.length ||
      a.originalIndex - b.originalIndex
  );

  const chosenByTeamId = new Map<string, string>();
  let tieBreakCursor = 0;

  for (const item of teamEligibleMeta) {
    const pool =
      item.nonConflicting.length > 0 ? item.nonConflicting : evaluators;

    let bestEvaluator = pool[tieBreakCursor % pool.length];
    let bestCount = counts.get(bestEvaluator.id) ?? 0;

    for (let offset = 1; offset < pool.length; offset += 1) {
      const candidate = pool[(tieBreakCursor + offset) % pool.length];
      const cCount = counts.get(candidate.id) ?? 0;
      if (cCount < bestCount) {
        bestEvaluator = candidate;
        bestCount = cCount;
      }
    }

    tieBreakCursor = (tieBreakCursor + 1) % evaluators.length;
    chosenByTeamId.set(item.team.id, bestEvaluator.id);
    counts.set(bestEvaluator.id, bestCount + 1);
  }

  const orderedAssignments = teams.map((team) => ({
    team,
    evaluator_id: chosenByTeamId.get(team.id) ?? evaluators[0].id,
  }));

  return recalculateDraftSlotTimes(
    orderedAssignments,
    evaluators,
    slotDate,
    startTime,
    minutesPerTeam,
    gapMinutes,
    conflictFieldKey
  );
}
