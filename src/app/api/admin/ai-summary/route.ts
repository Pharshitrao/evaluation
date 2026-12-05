import { NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/auth/session";

interface SummaryTeamInput {
  rank: number;
  teamName: string;
  projectTitle: string;
  evaluatorName: string;
  status: string;
  totalScore: number;
  feedback: string;
}

export async function POST(request: Request) {
  try {
    const isAdmin = await verifyAdminRequest();
    if (!isAdmin) {
      return NextResponse.json({ error: "Admin access required." }, { status: 403 });
    }

    const body = await request.json();
    const eventName = String(body.eventName ?? "Hackathon").trim();
    const roundNumber = Number(body.roundNumber) || 1;
    const maxPossible = Number(body.maxPossible) || 50;
    const teams = (Array.isArray(body.teams) ? body.teams : []) as SummaryTeamInput[];

    if (teams.length === 0) {
      return NextResponse.json(
        { error: "No team evaluation data available to summarize." },
        { status: 400 }
      );
    }

    const topSample = teams.slice(0, 20);
    const geminiKey = process.env.GEMINI_API_KEY?.trim();

    if (geminiKey) {
      try {
        const geminiRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(
            geminiKey
          )}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: {
                parts: [
                  {
                    text: "You are helping hackathon organizers finalize round awards and qualifiers. Summarize the top teams clearly in concise bullet points: standout projects, key strengths noted by evaluators, and any ties/drafts to double-check. Keep under 220 words.",
                  },
                ],
              },
              contents: [
                {
                  role: "user",
                  parts: [
                    {
                      text: JSON.stringify({
                        eventName,
                        roundNumber,
                        maxPossible,
                        topTeams: topSample,
                      }),
                    },
                  ],
                },
              ],
              generationConfig: { temperature: 0.25 },
            }),
          }
        );

        if (geminiRes.ok) {
          const json = await geminiRes.json();
          const summary = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (summary) {
            return NextResponse.json({ source: "gemini", summary });
          }
        }
      } catch {
        // Fall through to built-in structured digest
      }
    }

    // Fast deterministic built-in summary when no GEMINI_API_KEY is configured
    const scored = teams.filter((t) => t.status !== "Pending");
    const avg =
      scored.length > 0
        ? scored.reduce((s, t) => s + t.totalScore, 0) / scored.length
        : 0;
    const pendingOrDraft = teams.filter((t) => t.status !== "Submitted").length;

    const topLines = scored.slice(0, 5).map((t) => {
      const fb = t.feedback.trim()
        ? ` — Feedback: "${t.feedback.trim().slice(0, 140)}${
            t.feedback.trim().length > 140 ? "..." : ""
          }"`
        : "";
      return `• #${t.rank} ${t.teamName} (${t.projectTitle}) — ${t.totalScore.toFixed(
        1
      )}/${maxPossible.toFixed(1)} [${t.evaluatorName}]${fb}`;
    });

    const summary = [
      `${eventName} (Round ${roundNumber}) Evaluation Digest:`,
      `• Scored teams: ${scored.length}/${teams.length} (Average: ${avg.toFixed(
        1
      )} / ${maxPossible.toFixed(1)}).`,
      pendingOrDraft > 0
        ? `• Review notice: ${pendingOrDraft} team(s) are still Draft or Pending submission.`
        : "• All teams have final Submitted scores.",
      "",
      topLines.length > 0 ? "Top Ranked Standouts:\n" + topLines.join("\n") : "",
    ]
      .filter(Boolean)
      .join("\n");

    return NextResponse.json({ source: "built-in", summary });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not generate insights." },
      { status: 500 }
    );
  }
}
