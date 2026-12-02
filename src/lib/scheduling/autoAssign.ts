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
  gapMinutes: number
): DraftSlot[] {
  const baseStart = parseTimeToMinutes(startTime);
  const duration = Math.max(1, minutesPerTeam);
  const gap = Math.max(0, gapMinutes);

  const perEvaluatorOrder = new Map<string, number>();
  for (const ev of evaluators) {
    perEvaluatorOrder.set(ev.id, 0);
  }

  return assignments.map(({ team, evaluator_id }) => {
    const idx = perEvaluatorOrder.get(evaluator_id) ?? 0;
    perEvaluatorOrder.set(evaluator_id, idx + 1);

    const slotStartMin = baseStart + idx * (duration + gap);
    const slotEndMin = slotStartMin + duration;

    return {
      team_id: team.id,
      team_name: team.team_name,
      project_title: team.project_title,
      evaluator_id,
      slot_date: slotDate,
      start_time: formatMinutesToTime(slotStartMin),
      end_time: formatMinutesToTime(slotEndMin),
      sort_order: idx + 1,
    };
  });
}

/**
 * Evenly distributes teams across evaluators and generates back-to-back time slots.
 */
export function generateEvenDraftSlots(
  teams: Team[],
  evaluators: EvaluatorProfile[],
  slotDate: string,
  startTime: string,
  minutesPerTeam: number,
  gapMinutes: number
): DraftSlot[] {
  if (teams.length === 0 || evaluators.length === 0) return [];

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
    gapMinutes
  );
}
