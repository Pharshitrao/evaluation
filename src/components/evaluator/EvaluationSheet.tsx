"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CloudCheck,
  ExternalLink,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Users,
  Video,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ErrorBanner } from "@/components/ui/StatusBanner";
import { VoiceFeedbackBox } from "@/components/evaluator/VoiceFeedbackBox";
import type {
  EvaluationCriterion,
  EvaluationMode,
  RubricBand,
  ScoringMode,
  Team,
} from "@/types/database";

interface EvaluationSheetProps {
  slotId: string;
  eventId: string;
  roundNumber: number;
  eventName: string;
  evaluationMode?: EvaluationMode;
  scoringMode: ScoringMode;
  rubricTitle: string;
  rubricBands: RubricBand[];
  evaluatorId: string;
  meetingLink: string;
  slotDate: string;
  startTime: string;
  endTime: string;
  team: Team;
  criteria: EvaluationCriterion[];
  initialEvaluation: {
    id: string;
    feedback: string;
    is_submitted: boolean;
  } | null;
  initialScores: Record<string, number>;
  initialBandIds: Record<string, string>;
}

/**
 * Interactive scoring sheet supporting both Simple Points (0-10) and Weighted Rubric Matrix mode.
 */
export function EvaluationSheet({
  slotId,
  eventId,
  roundNumber,
  eventName,
  evaluationMode = "offline",
  scoringMode,
  rubricTitle,
  rubricBands,
  evaluatorId,
  meetingLink,
  slotDate,
  startTime,
  endTime,
  team,
  criteria,
  initialEvaluation,
  initialScores,
  initialBandIds,
}: EvaluationSheetProps) {
  const router = useRouter();
  const [started, setStarted] = useState(Boolean(initialEvaluation));
  const [evaluationId, setEvaluationId] = useState<string | null>(
    initialEvaluation?.id ?? null
  );
  const [scores, setScores] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const c of criteria) {
      map[c.id] = initialScores[c.id] ?? 0;
    }
    return map;
  });
  const [selectedBands, setSelectedBands] = useState<Record<string, string>>(
    () => ({ ...initialBandIds })
  );
  const [feedback, setFeedback] = useState(initialEvaluation?.feedback ?? "");
  const [isSubmitted, setIsSubmitted] = useState(
    initialEvaluation?.is_submitted ?? false
  );

  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">(
    initialEvaluation ? "saved" : "idle"
  );
  const [lastSavedTime, setLastSavedTime] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const evaluationIdRef = useRef<string | null>(initialEvaluation?.id ?? null);
  const scoresRef = useRef(scores);
  const selectedBandsRef = useRef(selectedBands);
  const feedbackRef = useRef(feedback);
  const isSubmittedRef = useRef(isSubmitted);

  useEffect(() => {
    scoresRef.current = scores;
  }, [scores]);

  useEffect(() => {
    selectedBandsRef.current = selectedBands;
  }, [selectedBands]);

  useEffect(() => {
    feedbackRef.current = feedback;
  }, [feedback]);

  useEffect(() => {
    isSubmittedRef.current = isSubmitted;
  }, [isSubmitted]);

  const maxBandScore = useMemo(
    () => Math.max(0, ...rubricBands.map((b) => Number(b.score) || 0)),
    [rubricBands]
  );

  const getCriterionMax = useCallback(
    (c: EvaluationCriterion) => {
      if (scoringMode === "rubric") {
        const weight = Number(c.weight_percent ?? 0);
        return Number(((maxBandScore * weight) / 100).toFixed(2));
      }
      return Number(c.max_score);
    },
    [maxBandScore, scoringMode]
  );

  const totalScore = useMemo(
    () =>
      criteria.reduce(
        (sum, c) => sum + (Number.isFinite(scores[c.id]) ? scores[c.id] : 0),
        0
      ),
    [criteria, scores]
  );

  const maxTotal = useMemo(
    () => criteria.reduce((sum, c) => sum + getCriterionMax(c), 0),
    [criteria, getCriterionMax]
  );

  const extraDetailEntries = useMemo(
    () =>
      Object.entries(team.extra_details ?? {}).filter(
        ([, val]) => String(val ?? "").trim() !== ""
      ),
    [team.extra_details]
  );

  const persistEvaluation = useCallback(
    async (
      nextScores: Record<string, number>,
      nextBands: Record<string, string>,
      nextFeedback: string,
      submitFlag: boolean
    ) => {
      setSaveState("saving");
      setError(null);

      try {
        const supabase = createClient();
        const computedTotal = criteria.reduce(
          (sum, c) => sum + (Number(nextScores[c.id]) || 0),
          0
        );

        let activeEvalId = evaluationIdRef.current;

        if (!activeEvalId) {
          const { data: created, error: createErr } = await supabase
            .from("evaluations")
            .upsert(
              {
                slot_id: slotId,
                event_id: eventId,
                round_number: roundNumber,
                team_id: team.id,
                evaluator_id: evaluatorId,
                feedback: nextFeedback,
                total_score: Number(computedTotal.toFixed(2)),
                is_submitted: false,
              },
              { onConflict: "slot_id" }
            )
            .select("id")
            .single();

          if (createErr || !created) {
            throw new Error(createErr?.message ?? "Failed to create evaluation.");
          }

          activeEvalId = created.id;
          evaluationIdRef.current = activeEvalId;
          setEvaluationId(activeEvalId);
        }

        const scoreRows = criteria.map((c) => {
          const critMax = Math.max(getCriterionMax(c), 0);
          return {
            evaluation_id: activeEvalId as string,
            criterion_id: c.id,
            score: Number(
              Math.min(critMax, Math.max(0, Number(nextScores[c.id]) || 0)).toFixed(2)
            ),
            selected_band_id: nextBands[c.id] ?? null,
          };
        });

        const { error: scoreErr } = await supabase
          .from("evaluation_scores")
          .upsert(scoreRows, { onConflict: "evaluation_id,criterion_id" });

        if (scoreErr) throw new Error(scoreErr.message);

        const { error: updErr } = await supabase
          .from("evaluations")
          .update({
            feedback: nextFeedback,
            total_score: Number(computedTotal.toFixed(2)),
            is_submitted: submitFlag,
          })
          .eq("id", activeEvalId);

        if (updErr) throw new Error(updErr.message);

        setSaveState("saved");
        setLastSavedTime(
          new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })
        );
        return true;
      } catch (err) {
        setSaveState("error");
        setError(
          err instanceof Error
            ? `Save failed: ${err.message}`
            : "Save failed. Please check your internet connection."
        );
        return false;
      }
    },
    [criteria, evaluatorId, eventId, getCriterionMax, roundNumber, slotId, team.id]
  );

  const scheduleAutosave = useCallback(
    (
      nextScores: Record<string, number>,
      nextBands: Record<string, string>,
      nextFeedback: string
    ) => {
      if (isSubmittedRef.current) return;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      setSaveState("saving");
      saveTimerRef.current = setTimeout(() => {
        persistEvaluation(nextScores, nextBands, nextFeedback, false);
      }, 650);
    },
    [persistEvaluation]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const handleStartEvaluation = async () => {
    setStarted(true);
    if (!evaluationId) {
      await persistEvaluation(scores, selectedBands, feedback, false);
    }
  };

  const handleScoreChange = (criterion: EvaluationCriterion, rawValue: string) => {
    if (isSubmittedRef.current) return;
    const parsed = rawValue === "" ? 0 : Number(rawValue);
    const critMax = getCriterionMax(criterion);
    const clamped = Number.isNaN(parsed)
      ? 0
      : Math.min(critMax, Math.max(0, parsed));

    const nextScores = { ...scoresRef.current, [criterion.id]: clamped };
    scoresRef.current = nextScores;
    setScores(nextScores);
    scheduleAutosave(nextScores, selectedBandsRef.current, feedbackRef.current);
  };

  const handleSelectBand = (criterion: EvaluationCriterion, band: RubricBand) => {
    if (isSubmittedRef.current) return;
    const weight = Number(criterion.weight_percent ?? 0);
    const weightedScore = Number(((Number(band.score) * weight) / 100).toFixed(2));

    const nextBands = { ...selectedBandsRef.current, [criterion.id]: band.id };
    const nextScores = { ...scoresRef.current, [criterion.id]: weightedScore };

    selectedBandsRef.current = nextBands;
    scoresRef.current = nextScores;
    setSelectedBands(nextBands);
    setScores(nextScores);
    scheduleAutosave(nextScores, nextBands, feedbackRef.current);
  };

  const handleFeedbackChange = useCallback(
    (nextFeedback: string) => {
      if (isSubmittedRef.current) return;
      feedbackRef.current = nextFeedback;
      setFeedback(nextFeedback);
      scheduleAutosave(scoresRef.current, selectedBandsRef.current, nextFeedback);
    },
    [scheduleAutosave]
  );

  const handleSubmitFinal = async () => {
    if (isSubmittedRef.current) return;

    const confirmed = window.confirm(
      `Submit final marks for "${team.team_name}" (Total: ${totalScore.toFixed(
        1
      )} / ${maxTotal.toFixed(
        1
      )})?\n\nOnce submitted, you CANNOT change these marks or feedback. Only the Admin can modify them afterwards.`
    );
    if (!confirmed) return;

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    const ok = await persistEvaluation(
      scoresRef.current,
      selectedBandsRef.current,
      feedbackRef.current,
      true
    );
    if (ok) {
      isSubmittedRef.current = true;
      setIsSubmitted(true);
      router.push("/evaluator/slots");
      router.refresh();
    }
  };

  return (
    <div className="space-y-6">
      <Link
        href="/evaluator/slots"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to My Slots
      </Link>

      {/* Team Details & Meeting Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                {eventName}
              </span>
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                Round {roundNumber}
              </span>
            </div>
            <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
              {team.team_name}
            </h1>
            <p className="mt-1 text-base font-medium text-slate-700 dark:text-slate-300">
              Project: {team.project_title}
            </p>
          </div>

          {evaluationMode === "online" ? (
            meetingLink ? (
              <a
                href={meetingLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
              >
                <Video className="h-4 w-4" />
                Join Google Meet
              </a>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                <Video className="h-3.5 w-3.5" />
                Online Evaluation · Google Meet link pending
              </span>
            )
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <MapPin className="h-3.5 w-3.5" />
              Offline / In-Person Evaluation
            </span>
          )}
        </div>

        <div className="mt-5 grid gap-3 border-t border-slate-100 pt-4 text-sm text-slate-600 sm:grid-cols-2 lg:grid-cols-4 dark:border-slate-800 dark:text-slate-300">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 shrink-0 text-slate-400" />
            <span>{slotDate}</span>
          </div>
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 shrink-0 text-slate-400" />
            <span>
              {startTime.slice(0, 5)} – {endTime.slice(0, 5)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 shrink-0 text-slate-400" />
            <span>{team.members || "Members not listed"}</span>
          </div>
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 shrink-0 text-slate-400" />
            <span className="truncate">{team.email || "No email"}</span>
          </div>
        </div>

        {extraDetailEntries.length > 0 && (
          <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Team Registration Details
            </h2>
            <dl className="mt-3 grid gap-3 sm:grid-cols-2">
              {extraDetailEntries.map(([label, rawVal]) => {
                const val = String(rawVal);
                const isUrl = /^https?:\/\//i.test(val);
                return (
                  <div
                    key={label}
                    className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      {label}
                    </dt>
                    <dd className="mt-1 break-words text-sm text-slate-900 dark:text-slate-100">
                      {isUrl ? (
                        <a
                          href={val}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                        >
                          <span className="break-all">{val}</span>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        </a>
                      ) : (
                        val
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
        )}

        {!started && (
          <div className="mt-6">
            <button
              type="button"
              onClick={handleStartEvaluation}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 sm:w-auto"
            >
              <ClipboardCheck className="h-4 w-4" />
              Start Evaluation
            </button>
          </div>
        )}
      </section>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      {started && isSubmitted && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
        >
          <Lock className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
          <div>
            <p className="font-bold">Evaluation Submitted &amp; Locked</p>
            <p className="mt-0.5 text-xs">
              Your marks and feedback for {team.team_name} have been submitted and
              locked. Evaluators cannot modify submitted marks — contact the Admin if any
              change is needed.
            </p>
          </div>
        </div>
      )}

      {/* Scoring Sheet */}
      {started && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {scoringMode === "rubric" && rubricTitle
                  ? rubricTitle
                  : "Scoring Sheet"}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isSubmitted
                  ? "Read-only view of your submitted scores."
                  : scoringMode === "rubric"
                  ? "Select a rating band for each criterion (weighted score calculates automatically)."
                  : "Decimals allowed (e.g. 7.5). Drafts autosave, then click Submit Final Marks below when done."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {!isSubmitted && (
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                  {saveState === "saving" && (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
                      <span>Saving draft...</span>
                    </>
                  )}
                  {saveState === "saved" && (
                    <>
                      <CloudCheck className="h-4 w-4 text-emerald-500" />
                      <span>
                        Draft saved{lastSavedTime ? ` at ${lastSavedTime}` : ""}
                      </span>
                    </>
                  )}
                </div>
              )}

              <div className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white">
                Total: {totalScore.toFixed(1)} / {maxTotal.toFixed(1)}
              </div>
            </div>
          </div>

          {/* Criteria List: Rubric Mode vs Simple Points Mode */}
          <div className="mt-5 space-y-5">
            {scoringMode === "rubric" && rubricBands.length > 0 ? (
              criteria.map((criterion) => {
                const weight = Number(criterion.weight_percent ?? 0);
                const critMax = getCriterionMax(criterion);
                const currentScore = scores[criterion.id] ?? 0;
                const activeBandId = selectedBands[criterion.id];

                return (
                  <div
                    key={criterion.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-white">
                          {criterion.name}
                        </span>
                        <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                          Weight: {weight}%
                        </span>
                      </div>
                      <span className="text-sm font-bold text-indigo-600 dark:text-indigo-400">
                        {currentScore.toFixed(1)} / {critMax.toFixed(1)} pts
                      </span>
                    </div>

                    <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                      {rubricBands.map((band) => {
                        const isSelected = activeBandId === band.id;
                        const desc = criterion.band_descriptions?.[band.id] ?? "";
                        return (
                          <button
                            key={band.id}
                            type="button"
                            disabled={isSubmitted}
                            onClick={() => handleSelectBand(criterion, band)}
                            className={`flex flex-col justify-between rounded-xl border-2 p-3 text-left transition disabled:cursor-not-allowed ${
                              isSelected
                                ? "border-blue-600 bg-blue-50 shadow-sm dark:border-blue-500 dark:bg-blue-950/40"
                                : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900"
                            }`}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-xs font-bold text-slate-900 dark:text-white">
                                  {band.title}
                                </span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                                  {band.score}
                                </span>
                              </div>
                              {desc && (
                                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                                  {desc}
                                </p>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            ) : (
              criteria.map((criterion) => {
                const current = scores[criterion.id] ?? 0;
                return (
                  <div
                    key={criterion.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor={`score-${criterion.id}`}
                        className="text-sm font-semibold text-slate-900 dark:text-white"
                      >
                        {criterion.name}
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id={`score-${criterion.id}`}
                          type="number"
                          disabled={isSubmitted}
                          min={0}
                          max={Number(criterion.max_score)}
                          step={0.5}
                          value={current}
                          onChange={(e) =>
                            handleScoreChange(criterion, e.target.value)
                          }
                          className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:disabled:bg-slate-800"
                        />
                        <span className="text-xs text-slate-500">
                          / {Number(criterion.max_score)}
                        </span>
                      </div>
                    </div>

                    <input
                      type="range"
                      disabled={isSubmitted}
                      min={0}
                      max={Number(criterion.max_score)}
                      step={0.5}
                      value={current}
                      onChange={(e) => handleScoreChange(criterion, e.target.value)}
                      aria-label={`${criterion.name} slider`}
                      className="mt-3 h-2 w-full cursor-pointer accent-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                    />
                  </div>
                );
              })
            )}
          </div>

          <div className="mt-6">
            <VoiceFeedbackBox
              value={feedback}
              onChange={handleFeedbackChange}
              disabled={isSubmitted}
            />
          </div>

          {!isSubmitted && (
            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50/80 p-4 dark:border-amber-900/50 dark:bg-amber-950/30">
              <div className="text-xs text-amber-900 dark:text-amber-200">
                <p className="font-bold">Ready to finish evaluating {team.team_name}?</p>
                <p className="mt-0.5">
                  Click <strong>Submit Final Marks</strong> when done. Once submitted,
                  marks are locked and only the Admin can edit them.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSubmitFinal}
                disabled={saveState === "saving"}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                Submit Final Marks
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
