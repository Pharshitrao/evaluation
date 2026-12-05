import type { EvaluatorProfile, Team } from "@/types/database";
import type { BreakInterval, ParsedAiSchedulePlan } from "./scheduleTypes";

function to24HourTime(hourRaw: number, minRaw: number, ampm?: string): string | null {
  let h = hourRaw;
  const m = minRaw || 0;
  if (m < 0 || m > 59) return null;

  const mer = (ampm ?? "").toLowerCase();
  if (mer === "pm" && h >= 1 && h <= 11) h += 12;
  else if (mer === "am" && h === 12) h = 0;

  if (h < 0 || h > 23) return null;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function addMinutesToTime(hhmm: string, addMin: number): string {
  const [hStr, mStr] = hhmm.split(":");
  const total = ((Number(hStr) || 0) * 60 + (Number(mStr) || 0) + addMin) % 1440;
  const safe = (total + 1440) % 1440;
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(
    2,
    "0"
  )}`;
}

function findMatchingEvaluator(
  clause: string,
  evaluators: EvaluatorProfile[]
): EvaluatorProfile | undefined {
  const lower = clause.toLowerCase();
  // Prefer longest full name match first
  const sorted = [...evaluators].sort((a, b) => b.name.length - a.name.length);
  for (const ev of sorted) {
    const cleanName = ev.name.toLowerCase().trim();
    if (cleanName && lower.includes(cleanName)) return ev;
    const parts = cleanName
      .split(/\s+/)
      .filter((p) => p.length >= 3 && !["dr.", "mr.", "ms.", "prof."].includes(p));
    if (parts.some((p) => new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(clause))) {
      return ev;
    }
  }
  return undefined;
}

/**
 * Deterministic built-in natural-language parser for scheduling rules (works offline without external AI keys).
 */
export function parseSchedulePromptLocally(
  prompt: string,
  evaluators: EvaluatorProfile[],
  teams: Team[],
  availableTracks: string[]
): ParsedAiSchedulePlan {
  const text = prompt.trim();
  const breaks: BreakInterval[] = [];
  const evaluatorUpdates: NonNullable<ParsedAiSchedulePlan["evaluatorUpdates"]> = [];
  const teamLocks: NonNullable<ParsedAiSchedulePlan["teamLocks"]> = [];
  const summaryNotes: string[] = [];

  let startTime: string | undefined;
  let cutoffTime: string | undefined;
  let minutesPerTeam: number | undefined;
  let gapMinutes: number | undefined;
  let judgesPerTeam: number | undefined;
  let compareRuleMode: ParsedAiSchedulePlan["compareRuleMode"];
  let autoBreakEvery: number | undefined;
  let autoBreakMinutes: number | undefined;

  const clauses = text
    .split(/(?:\.|;|\n|\band\b(?=\s+(?:add|put|give|assign|make|keep|judge|eval|start|finish|end|set|skip|avoid|lunch|tea|break)))/i)
    .map((c) => c.trim())
    .filter(Boolean);

  const timeRangeRegex =
    /(?:from\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|to|until|till)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i;

  for (const clause of clauses) {
    const lower = clause.toLowerCase();

    // 1. Auto-break every N teams ("10 min break every 5 teams")
    const everyBreakMatch = clause.match(
      /(\d+)\s*(?:min(?:ute)?s?)\s+(?:rest\s+|buffer\s+)?break\s+(?:after\s+)?every\s+(\d+)\s*(?:teams?|slots?)/i
    );
    if (everyBreakMatch) {
      autoBreakMinutes = Math.max(1, Number(everyBreakMatch[1]));
      autoBreakEvery = Math.max(1, Number(everyBreakMatch[2]));
      summaryNotes.push(
        `Auto-break: ${autoBreakMinutes} min every ${autoBreakEvery} teams`
      );
      continue;
    }

    // 2. Named break interval ("lunch break 1:00 pm to 1:45 pm" or "45 min lunch break at 1 pm")
    if (/\b(?:lunch|tea|coffee|snack|dinner|break)\b/i.test(lower)) {
      const label = lower.includes("lunch")
        ? "Lunch Break"
        : lower.includes("tea")
        ? "Tea Break"
        : lower.includes("coffee")
        ? "Coffee Break"
        : lower.includes("dinner")
        ? "Dinner Break"
        : "Break";

      const rangeMatch = clause.match(timeRangeRegex);
      if (rangeMatch) {
        const s = to24HourTime(
          Number(rangeMatch[1]),
          Number(rangeMatch[2] || 0),
          rangeMatch[3] || rangeMatch[6]
        );
        const e = to24HourTime(
          Number(rangeMatch[4]),
          Number(rangeMatch[5] || 0),
          rangeMatch[6] || rangeMatch[3]
        );
        if (s && e) {
          breaks.push({
            id: `brk-${breaks.length + 1}-${Date.now()}`,
            label,
            start: s,
            end: e,
          });
          summaryNotes.push(`${label}: ${s}–${e}`);
          continue;
        }
      }

      const durAtMatch = clause.match(
        /(\d+)\s*(?:min(?:ute)?s?)\s+.*?\bat\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i
      );
      const atDurMatch = clause.match(
        /\bat\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s+(?:for\s+)?(\d+)\s*(?:min(?:ute)?s?)/i
      );
      if (durAtMatch) {
        const start = to24HourTime(
          Number(durAtMatch[2]),
          Number(durAtMatch[3] || 0),
          durAtMatch[4]
        );
        if (start) {
          const end = addMinutesToTime(start, Number(durAtMatch[1]));
          breaks.push({
            id: `brk-${breaks.length + 1}-${Date.now()}`,
            label,
            start,
            end,
          });
          summaryNotes.push(`${label}: ${start}–${end}`);
          continue;
        }
      } else if (atDurMatch) {
        const start = to24HourTime(
          Number(atDurMatch[1]),
          Number(atDurMatch[2] || 0),
          atDurMatch[3]
        );
        if (start) {
          const end = addMinutesToTime(start, Number(atDurMatch[4]));
          breaks.push({
            id: `brk-${breaks.length + 1}-${Date.now()}`,
            label,
            start,
            end,
          });
          summaryNotes.push(`${label}: ${start}–${end}`);
          continue;
        }
      }
    }

    // 3. Per-evaluator instructions (availability, max teams, track, pinned team)
    const matchedEval = findMatchingEvaluator(clause, evaluators);
    if (matchedEval) {
      let existingUpd = evaluatorUpdates.find(
        (u) => u.evaluatorId === matchedEval.id
      );
      const ensureUpd = () => {
        if (!existingUpd) {
          existingUpd = {
            evaluatorId: matchedEval.id,
            evaluatorName: matchedEval.name,
          };
          evaluatorUpdates.push(existingUpd);
        }
        return existingUpd;
      };

      const rangeMatch = clause.match(timeRangeRegex);
      if (rangeMatch) {
        const s = to24HourTime(
          Number(rangeMatch[1]),
          Number(rangeMatch[2] || 0),
          rangeMatch[3] || rangeMatch[6]
        );
        const e = to24HourTime(
          Number(rangeMatch[4]),
          Number(rangeMatch[5] || 0),
          rangeMatch[6] || rangeMatch[3]
        );
        if (s && e) {
          const u = ensureUpd();
          u.availableFrom = s;
          u.availableTo = e;
          summaryNotes.push(`${matchedEval.name}: available ${s}–${e}`);
        }
      } else {
        const beforeMatch = clause.match(
          /(?:before|until|till|by)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i
        );
        const afterMatch = clause.match(
          /(?:after|from)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i
        );
        if (beforeMatch) {
          const t = to24HourTime(
            Number(beforeMatch[1]),
            Number(beforeMatch[2] || 0),
            beforeMatch[3]
          );
          if (t) {
            ensureUpd().availableTo = t;
            summaryNotes.push(`${matchedEval.name}: until ${t}`);
          }
        }
        if (afterMatch) {
          const t = to24HourTime(
            Number(afterMatch[1]),
            Number(afterMatch[2] || 0),
            afterMatch[3]
          );
          if (t) {
            ensureUpd().availableFrom = t;
            summaryNotes.push(`${matchedEval.name}: from ${t}`);
          }
        }
      }

      const maxMatch = clause.match(
        /(?:max(?:imum)?|at most|only|limit(?:\s+to)?)\s*(\d+)\s*(?:teams?|slots?)/i
      );
      if (maxMatch) {
        const cap = Math.max(1, Number(maxMatch[1]));
        ensureUpd().maxTeams = cap;
        summaryNotes.push(`${matchedEval.name}: max ${cap} teams`);
      }

      const matchedTracks = availableTracks.filter((tr) =>
        lower.includes(tr.toLowerCase())
      );
      if (matchedTracks.length > 0) {
        ensureUpd().preferredTracks = matchedTracks.join(", ");
        summaryNotes.push(
          `${matchedEval.name}: track ${matchedTracks.join(", ")}`
        );
      }

      // Check pinned team mentions ("assign TeamVortex to Priya")
      for (const t of teams) {
        if (t.team_name.trim().length >= 3 && lower.includes(t.team_name.toLowerCase())) {
          teamLocks.push({
            teamId: t.id,
            teamName: t.team_name,
            evaluatorId: matchedEval.id,
            evaluatorName: matchedEval.name,
          });
          summaryNotes.push(`Pin ${t.team_name} → ${matchedEval.name}`);
        }
      }
    }

    // 4. Global start / finish cutoff / durations / panel size / conflict rules
    const startMatch = clause.match(
      /start\s+(?:time\s+)?(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i
    );
    if (startMatch) {
      const t = to24HourTime(
        Number(startMatch[1]),
        Number(startMatch[2] || 0),
        startMatch[3]
      );
      if (t) {
        startTime = t;
        summaryNotes.push(`Start time: ${t}`);
      }
    }

    if (!matchedEval) {
      const cutoffMatch = clause.match(
        /(?:finish|end|complete|wrap up)\s+(?:before|by|at)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i
      );
      if (cutoffMatch) {
        const t = to24HourTime(
          Number(cutoffMatch[1]),
          Number(cutoffMatch[2] || 0),
          cutoffMatch[3]
        );
        if (t) {
          cutoffTime = t;
          summaryNotes.push(`Finish cutoff: ${t}`);
        }
      }
    }

    const perTeamMatch = clause.match(
      /(\d+)\s*(?:min(?:ute)?s?)\s*(?:per\s*team|each|\/\s*team)/i
    );
    if (perTeamMatch) {
      minutesPerTeam = Math.min(180, Math.max(1, Number(perTeamMatch[1])));
      summaryNotes.push(`${minutesPerTeam} min per team`);
    }

    const gapMatch = clause.match(/(\d+)\s*(?:min(?:ute)?s?)\s*(?:gap|buffer)/i);
    if (gapMatch) {
      gapMinutes = Math.min(60, Math.max(0, Number(gapMatch[1])));
      summaryNotes.push(`${gapMinutes} min gap`);
    }

    const judgesMatch = clause.match(
      /(?:(\d+)\s*(?:judges?|evaluators?)\s*(?:per|for each)\s*team|panel\s*(?:of\s*)?(\d+))/i
    );
    if (judgesMatch) {
      const jCount = Number(judgesMatch[1] || judgesMatch[2]);
      if (jCount >= 1) {
        judgesPerTeam = Math.min(evaluators.length || 5, jCount);
        summaryNotes.push(`${judgesPerTeam} judges per team`);
      }
    }

    if (
      /\b(?:avoid|skip|different)\b.*\b(?:same\s+)?(?:college|org|institution|university)/i.test(
        lower
      )
    ) {
      compareRuleMode = "avoid";
      summaryNotes.push("Rule: Avoid same college/organization");
    } else if (
      /\b(?:match|require|same)\b.*\b(?:track|domain|category)/i.test(lower)
    ) {
      compareRuleMode = "require";
      summaryNotes.push("Rule: Match track/category");
    } else if (/\b(?:ignore|turn off|disable)\b.*\bconflict/i.test(lower)) {
      compareRuleMode = "off";
      summaryNotes.push("Rule: Conflict check off");
    }
  }

  return {
    source: "built-in",
    summary:
      summaryNotes.length > 0
        ? `Parsed ${summaryNotes.length} rule(s): ${summaryNotes.join(" · ")}`
        : "No specific timing, break, or judge constraints were recognized. Try phrasing like: 'Lunch break 1:00 PM to 1:45 PM, Dr. Priya available 10 AM to 1 PM, 10 min break every 5 teams'.",
    startTime,
    cutoffTime,
    minutesPerTeam,
    gapMinutes,
    judgesPerTeam,
    compareRuleMode,
    breaks: breaks.length > 0 ? breaks : undefined,
    autoBreakEvery,
    autoBreakMinutes,
    evaluatorUpdates: evaluatorUpdates.length > 0 ? evaluatorUpdates : undefined,
    teamLocks: teamLocks.length > 0 ? teamLocks : undefined,
  };
}
