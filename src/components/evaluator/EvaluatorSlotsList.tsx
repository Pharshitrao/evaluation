"use client";

import Link from "next/link";
import { Calendar, CheckCircle2, Clock, FileEdit, ArrowRight, MapPin, Video } from "lucide-react";
import type { EvaluationMode } from "@/types/database";

export interface EvaluatorSlotItem {
  slotId: string;
  roundNumber: number;
  eventName: string;
  evaluationMode: EvaluationMode;
  teamName: string;
  projectTitle: string;
  slotDate: string;
  startTime: string;
  endTime: string;
  meetingLink: string;
  totalScore: number | null;
  isSubmitted: boolean;
  hasEvaluation: boolean;
}

/**
 * Displays the evaluator's assigned judging slots with Round badges on mobile and desktop.
 */
export function EvaluatorSlotsList({
  evaluatorName,
  slots,
}: {
  evaluatorName: string;
  slots: EvaluatorSlotItem[];
}) {
  const totalCount = slots.length;
  const doneCount = slots.filter((s) => s.isSubmitted).length;
  const remainingCount = totalCount - doneCount;
  const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl dark:text-white">
            Welcome, {evaluatorName}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Tap any assigned team slot below to view details, join the meeting, and enter
            scores.
          </p>
        </div>
        {totalCount > 0 && (
          <div className="text-right text-xs font-semibold text-slate-600 dark:text-slate-300">
            {doneCount} of {totalCount} teams completed ({progressPct}%)
          </div>
        )}
      </div>

      {/* Team Evaluation Counts Summary */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            To Evaluate (Total)
          </p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">
            {totalCount}
          </p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 shadow-xs dark:border-emerald-900/60 dark:bg-emerald-950/30">
          <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
            Done (Submitted)
          </p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-700 dark:text-emerald-300">
            {doneCount}
          </p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 shadow-xs dark:border-amber-900/60 dark:bg-amber-950/30">
          <p className="text-[11px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300">
            Remaining
          </p>
          <p className="mt-1 text-2xl font-extrabold text-amber-700 dark:text-amber-300">
            {remainingCount}
          </p>
        </div>
      </div>

      {slots.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
          No active judging slots have been assigned to you yet. Please check back with
          your event Admin.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {slots.map((slot) => (
            <div
              key={slot.slotId}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-emerald-400 dark:border-slate-800 dark:bg-slate-900"
            >
              <div>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                      {slot.eventName}
                    </span>
                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                      Round {slot.roundNumber}
                    </span>
                  </div>
                  {slot.isSubmitted ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Submitted ({slot.totalScore?.toFixed(1) ?? "0.0"})
                    </span>
                  ) : slot.hasEvaluation ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                      <FileEdit className="h-3.5 w-3.5" />
                      Draft ({slot.totalScore?.toFixed(1) ?? "0.0"})
                    </span>
                  ) : (
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      Pending
                    </span>
                  )}
                </div>

                <h2 className="mt-2 text-lg font-bold text-slate-900 dark:text-white">
                  {slot.teamName}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {slot.projectTitle}
                </p>

                <div className="mt-4 flex flex-wrap gap-4 text-xs text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" />
                    {slot.slotDate}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" />
                    {slot.startTime.slice(0, 5)} – {slot.endTime.slice(0, 5)}
                  </span>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                <Link
                  href={`/evaluator/evaluate/${slot.slotId}`}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
                >
                  {slot.hasEvaluation ? "Open Evaluation" : "View & Start Evaluation"}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>

                {slot.evaluationMode === "online" ? (
                  slot.meetingLink ? (
                    <a
                      href={slot.meetingLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Join Google Meet"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                    >
                      <Video className="h-3.5 w-3.5" />
                      Google Meet
                    </a>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-2 text-[11px] font-medium text-slate-500 dark:border-slate-700 dark:text-slate-400">
                      <Video className="h-3 w-3" />
                      Online
                    </span>
                  )
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-2 text-[11px] font-medium text-slate-500 dark:border-slate-700 dark:text-slate-400">
                    <MapPin className="h-3 w-3" />
                    Offline
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
