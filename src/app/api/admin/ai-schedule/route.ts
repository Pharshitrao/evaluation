import { NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/auth/session";
import { parseSchedulePromptLocally } from "@/lib/scheduling/aiRuleParser";
import type { ParsedAiSchedulePlan } from "@/lib/scheduling/scheduleTypes";
import type { EvaluatorProfile, Team } from "@/types/database";

function isValidTime(val: unknown): val is string {
  return typeof val === "string" && /^\d{2}:\d{2}$/.test(val.trim());
}

export async function POST(request: Request) {
  try {
    const isAdmin = await verifyAdminRequest();
    if (!isAdmin) {
      return NextResponse.json({ error: "Admin access required." }, { status: 403 });
    }

    const body = await request.json();
    const prompt = String(body.prompt ?? "").trim();
    const evaluators = (Array.isArray(body.evaluators) ? body.evaluators : []) as EvaluatorProfile[];
    const teams = (Array.isArray(body.teams) ? body.teams : []) as Team[];
    const availableTracks = (
      Array.isArray(body.availableTracks) ? body.availableTracks : []
    ).map(String);

    if (!prompt) {
      return NextResponse.json(
        { error: "Enter scheduling instructions for the AI assistant." },
        { status: 400 }
      );
    }

    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    if (geminiKey) {
      try {
        const evalContext = evaluators.map((e) => ({
          id: e.id,
          name: e.name,
          organization: e.organization ?? "",
        }));
        const teamContext = teams.slice(0, 120).map((t) => ({
          id: t.id,
          name: t.team_name,
        }));

        const systemInstruction = [
          "Convert the user's hackathon judging schedule instructions into strict JSON.",
          "Return ONLY valid JSON with optional keys:",
          "{",
          '  "summary": "1-2 sentence explanation of rules applied",',
          '  "startTime": "HH:MM" (24h format),',
          '  "cutoffTime": "HH:MM" (24h format),',
          '  "minutesPerTeam": number,',
          '  "gapMinutes": number,',
          '  "judgesPerTeam": number,',
          '  "compareRuleMode": "off" | "avoid" | "require",',
          '  "breaks": [{"label": string, "start": "HH:MM", "end": "HH:MM"}],',
          '  "autoBreakEvery": number,',
          '  "autoBreakMinutes": number,',
          '  "evaluatorUpdates": [{"evaluatorId": string, "evaluatorName": string, "availableFrom": "HH:MM", "availableTo": "HH:MM", "maxTeams": number, "preferredTracks": string}],',
          '  "teamLocks": [{"teamId": string, "teamName": string, "evaluatorId": string, "evaluatorName": string}]',
          "}",
          "Match evaluatorId and teamId strictly from the provided lists.",
        ].join("\n");

        const geminiRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(
            geminiKey
          )}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemInstruction }] },
              contents: [
                {
                  role: "user",
                  parts: [
                    {
                      text: JSON.stringify({
                        instructions: prompt,
                        evaluators: evalContext,
                        availableTracks,
                        teams: teamContext,
                      }),
                    },
                  ],
                },
              ],
              generationConfig: {
                responseMimeType: "application/json",
                temperature: 0.1,
              },
            }),
          }
        );

        if (geminiRes.ok) {
          const geminiJson = await geminiRes.json();
          const rawText =
            geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
          if (rawText) {
            const parsed = JSON.parse(rawText) as Record<string, unknown>;
            const evalIdSet = new Set(evaluators.map((e) => e.id));
            const teamIdSet = new Set(teams.map((t) => t.id));

            const plan: ParsedAiSchedulePlan = {
              source: "gemini",
              summary:
                typeof parsed.summary === "string" && parsed.summary
                  ? parsed.summary
                  : "Applied Gemini AI schedule rules.",
              startTime: isValidTime(parsed.startTime) ? parsed.startTime : undefined,
              cutoffTime: isValidTime(parsed.cutoffTime) ? parsed.cutoffTime : undefined,
              minutesPerTeam:
                typeof parsed.minutesPerTeam === "number" && parsed.minutesPerTeam >= 1
                  ? Math.min(180, Math.round(parsed.minutesPerTeam))
                  : undefined,
              gapMinutes:
                typeof parsed.gapMinutes === "number" && parsed.gapMinutes >= 0
                  ? Math.min(60, Math.round(parsed.gapMinutes))
                  : undefined,
              judgesPerTeam:
                typeof parsed.judgesPerTeam === "number" && parsed.judgesPerTeam >= 1
                  ? Math.min(evaluators.length || 5, Math.round(parsed.judgesPerTeam))
                  : undefined,
              compareRuleMode:
                parsed.compareRuleMode === "off" ||
                parsed.compareRuleMode === "avoid" ||
                parsed.compareRuleMode === "require"
                  ? parsed.compareRuleMode
                  : undefined,
              breaks: Array.isArray(parsed.breaks)
                ? parsed.breaks
                    .filter(
                      (b): b is { label?: string; start: string; end: string } =>
                        Boolean(b && isValidTime((b as { start?: unknown }).start) && isValidTime((b as { end?: unknown }).end))
                    )
                    .map((b, idx) => ({
                      id: `ai-brk-${idx}-${Date.now()}`,
                      label: String(b.label || "Break").trim(),
                      start: b.start,
                      end: b.end,
                    }))
                : undefined,
              autoBreakEvery:
                typeof parsed.autoBreakEvery === "number" && parsed.autoBreakEvery >= 1
                  ? Math.round(parsed.autoBreakEvery)
                  : undefined,
              autoBreakMinutes:
                typeof parsed.autoBreakMinutes === "number" && parsed.autoBreakMinutes >= 1
                  ? Math.round(parsed.autoBreakMinutes)
                  : undefined,
              evaluatorUpdates: Array.isArray(parsed.evaluatorUpdates)
                ? (parsed.evaluatorUpdates as Array<Record<string, unknown>>)
                    .filter((u) => typeof u.evaluatorId === "string" && evalIdSet.has(u.evaluatorId))
                    .map((u) => ({
                      evaluatorId: String(u.evaluatorId),
                      evaluatorName:
                        evaluators.find((e) => e.id === u.evaluatorId)?.name ??
                        String(u.evaluatorName ?? "Judge"),
                      availableFrom: isValidTime(u.availableFrom)
                        ? u.availableFrom
                        : undefined,
                      availableTo: isValidTime(u.availableTo) ? u.availableTo : undefined,
                      maxTeams:
                        typeof u.maxTeams === "number" && u.maxTeams >= 1
                          ? Math.round(u.maxTeams)
                          : undefined,
                      preferredTracks:
                        typeof u.preferredTracks === "string"
                          ? u.preferredTracks
                          : undefined,
                    }))
                : undefined,
              teamLocks: Array.isArray(parsed.teamLocks)
                ? (parsed.teamLocks as Array<Record<string, unknown>>)
                    .filter(
                      (l) =>
                        typeof l.teamId === "string" &&
                        teamIdSet.has(l.teamId) &&
                        typeof l.evaluatorId === "string" &&
                        evalIdSet.has(l.evaluatorId)
                    )
                    .map((l) => ({
                      teamId: String(l.teamId),
                      teamName:
                        teams.find((t) => t.id === l.teamId)?.team_name ??
                        String(l.teamName ?? "Team"),
                      evaluatorId: String(l.evaluatorId),
                      evaluatorName:
                        evaluators.find((e) => e.id === l.evaluatorId)?.name ??
                        String(l.evaluatorName ?? "Judge"),
                    }))
                : undefined,
            };

            return NextResponse.json({ plan });
          }
        }
      } catch {
        // Fall through seamlessly to built-in parser if Gemini request or JSON fails
      }
    }

    const fallbackPlan = parseSchedulePromptLocally(
      prompt,
      evaluators,
      teams,
      availableTracks
    );
    return NextResponse.json({ plan: fallbackPlan });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not parse schedule prompt." },
      { status: 500 }
    );
  }
}
