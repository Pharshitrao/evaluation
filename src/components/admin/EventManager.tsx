"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Archive,
  Calendar,
  Clock,
  FolderOpen,
  MapPin,
  Plus,
  RotateCcw,
  Trash2,
  Video,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  ErrorBanner,
  LoadingSpinner,
  SuccessBanner,
} from "@/components/ui/StatusBanner";
import type { EvaluationMode, HackathonEvent } from "@/types/database";

const MAX_ACTIVE_EVENTS = 3;

/**
 * Admin Hub component to create and manage up to 3 active hackathon events at once (supports any number of rounds).
 */
export function EventManager({
  adminUserId,
  initialEvents,
  initialError = null,
}: {
  adminUserId: string;
  initialEvents?: HackathonEvent[];
  initialError?: string | null;
}) {
  const [events, setEvents] = useState<HackathonEvent[]>(initialEvents ?? []);
  const [loading, setLoading] = useState(initialEvents === undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [success, setSuccess] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [eventDate, setEventDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [startTime, setStartTime] = useState("10:00");
  const [minutesPerTeam, setMinutesPerTeam] = useState(10);
  const [gapMinutes, setGapMinutes] = useState(2);
  const [totalRounds, setTotalRounds] = useState(1);
  const [evaluationMode, setEvaluationMode] = useState<EvaluationMode>("offline");

  const loadEvents = useCallback(async (withSpinner = false) => {
    if (withSpinner) setLoading(true);
    const supabase = createClient();
    const { data, error: fetchErr } = await supabase
      .from("events")
      .select("*")
      .order("created_at", { ascending: false });

    if (fetchErr) {
      setError(fetchErr.message);
    } else {
      setError(null);
      setEvents((data ?? []) as HackathonEvent[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (initialEvents !== undefined) return;
    let active = true;
    const supabase = createClient();
    supabase
      .from("events")
      .select("*")
      .order("created_at", { ascending: false })
      .then(({ data, error: fetchErr }) => {
        if (!active) return;
        if (fetchErr) {
          setError(fetchErr.message);
        } else {
          setEvents((data ?? []) as HackathonEvent[]);
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialEvents]);

  const activeEvents = events.filter((e) => e.status === "active");
  const archivedEvents = events.filter((e) => e.status === "archived");
  const canCreateMore = activeEvents.length < MAX_ACTIVE_EVENTS;

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateMore) {
      setError("You already have 3 active events. Archive or delete one first.");
      return;
    }

    setSaving(true);
    setError(null);
    setSuccess(null);

    const supabase = createClient();
    const basePayload = {
      name: name.trim(),
      description: description.trim() || null,
      event_date: eventDate || null,
      start_time: startTime || null,
      minutes_per_team: Number(minutesPerTeam) || 10,
      gap_minutes: Number(gapMinutes) || 0,
      total_rounds: Math.max(1, Math.floor(Number(totalRounds) || 1)),
      current_round: 1,
      status: "active",
      created_by: adminUserId,
    };

    let { error: insertErr } = await supabase.from("events").insert({
      ...basePayload,
      evaluation_mode: evaluationMode,
    });

    let schemaNote = "";
    if (insertErr && /evaluation_mode/i.test(insertErr.message)) {
      const retry = await supabase.from("events").insert(basePayload);
      insertErr = retry.error;
      schemaNote =
        " (Run supabase/09_evaluation_mode.sql in Supabase SQL Editor to save Online/Offline mode.)";
    }

    if (insertErr) {
      setError(insertErr.message);
    } else {
      setName("");
      setDescription("");
      setTotalRounds(1);
      setEvaluationMode("offline");
      setSuccess(
        `Event created! Open it below to configure criteria, participants, evaluators, and rounds.${schemaNote}`
      );
      await loadEvents();
    }
    setSaving(false);
  };

  const handleToggleStatus = async (ev: HackathonEvent) => {
    const nextStatus = ev.status === "active" ? "archived" : "active";
    if (nextStatus === "active" && !canCreateMore) {
      setError("Cannot restore: you already have 3 active events.");
      return;
    }

    setError(null);
    const supabase = createClient();
    const { error: updateErr } = await supabase
      .from("events")
      .update({ status: nextStatus })
      .eq("id", ev.id);

    if (updateErr) {
      setError(updateErr.message);
    } else {
      await loadEvents();
    }
  };

  const handleDeleteEvent = async (ev: HackathonEvent) => {
    const ok = window.confirm(
      `Delete "${ev.name}"? This removes all teams, evaluators, slots, and scores inside this event.`
    );
    if (!ok) return;

    setError(null);
    const supabase = createClient();
    const { error: deleteErr } = await supabase.from("events").delete().eq("id", ev.id);
    if (deleteErr) {
      setError(deleteErr.message);
    } else {
      setSuccess(`Deleted event "${ev.name}".`);
      await loadEvents();
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl dark:text-white">
            Admin Event Hub
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Organize up to <strong>3 active hackathon events</strong> at a time. Each event
            has its own teams, evaluators, criteria, slots, and results.
          </p>
        </div>
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300">
          Active Events: {activeEvents.length} / {MAX_ACTIVE_EVENTS}
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {/* Create Event Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
          <Plus className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          Create New Event
        </h2>

        {!canCreateMore && (
          <p className="mt-2 text-sm text-amber-600 dark:text-amber-400">
            Maximum 3 active events reached. Archive or delete one below to create another.
          </p>
        )}

        <form onSubmit={handleCreateEvent} className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              Event Name *
            </label>
            <input
              type="text"
              required
              disabled={!canCreateMore || saving}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. FinTech Hackathon 2026"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              Description (Optional)
            </label>
            <input
              type="text"
              disabled={!canCreateMore || saving}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short summary for this event track or round"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              Event Date
            </label>
            <input
              type="date"
              disabled={!canCreateMore || saving}
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              Default Start Time
            </label>
            <input
              type="time"
              disabled={!canCreateMore || saving}
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              Minutes per Team
            </label>
            <input
              type="number"
              min={1}
              max={180}
              disabled={!canCreateMore || saving}
              value={minutesPerTeam}
              onChange={(e) => setMinutesPerTeam(Number(e.target.value))}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              Gap Between Teams (Minutes)
            </label>
            <input
              type="number"
              min={0}
              max={60}
              disabled={!canCreateMore || saving}
              value={gapMinutes}
              onChange={(e) => setGapMinutes(Number(e.target.value))}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="create-event-rounds"
              className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300"
            >
              Number of Rounds (Any Number)
            </label>
            <div className="mt-1.5 flex flex-wrap items-center gap-3">
              <input
                id="create-event-rounds"
                type="number"
                min={1}
                step={1}
                disabled={!canCreateMore || saving}
                value={totalRounds}
                onChange={(e) =>
                  setTotalRounds(Math.max(1, Math.floor(Number(e.target.value) || 1)))
                }
                className="w-36 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-indigo-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Enter any number of rounds (1, 2, 3, 5, etc.). You manage each round
                yourself — qualifying teams in Results, publishing Criteria per round,
                scheduling slots, and activating rounds.
              </span>
            </div>
          </div>

          <div className="sm:col-span-2">
            <span className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              Will this evaluation be Online or Offline?
            </span>
            <div className="mt-1.5 grid gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                disabled={!canCreateMore || saving}
                onClick={() => setEvaluationMode("offline")}
                className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs transition ${
                  evaluationMode === "offline"
                    ? "border-indigo-500 bg-indigo-50 text-indigo-800 ring-2 ring-indigo-500/20 dark:bg-indigo-950/60 dark:text-indigo-200"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                }`}
              >
                <MapPin className="h-4 w-4 shrink-0" />
                <div>
                  <p className="font-bold">Offline (In-Person)</p>
                  <p className="text-[11px] opacity-80">On-site judging without Google Meet links</p>
                </div>
              </button>

              <button
                type="button"
                disabled={!canCreateMore || saving}
                onClick={() => setEvaluationMode("online")}
                className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs transition ${
                  evaluationMode === "online"
                    ? "border-emerald-500 bg-emerald-50 text-emerald-800 ring-2 ring-emerald-500/20 dark:bg-emerald-950/60 dark:text-emerald-200"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                }`}
              >
                <Video className="h-4 w-4 shrink-0" />
                <div>
                  <p className="font-bold">Online (Google Meet)</p>
                  <p className="text-[11px] opacity-80">Enables Google Meet links on Schedule &amp; Evaluator view</p>
                </div>
              </button>
            </div>
          </div>

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={!canCreateMore || saving}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {saving ? "Creating Event..." : "Create Event"}
            </button>
          </div>
        </form>
      </section>

      {/* Active Events List */}
      <section className="space-y-4">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          Active Events
        </h2>

        {loading ? (
          <LoadingSpinner label="Loading your events..." />
        ) : activeEvents.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
            No active events yet. Create your first hackathon event above!
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            {activeEvents.map((ev) => (
              <div
                key={ev.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {ev.name}
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          ev.evaluation_mode === "online"
                            ? "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
                            : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                        }`}
                      >
                        {ev.evaluation_mode === "online" ? (
                          <>
                            <Video className="h-3 w-3" />
                            Online · Meet
                          </>
                        ) : (
                          <>
                            <MapPin className="h-3 w-3" />
                            Offline
                          </>
                        )}
                      </span>
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        Active
                      </span>
                    </div>
                  </div>
                  {ev.description && (
                    <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
                      {ev.description}
                    </p>
                  )}
                  <div className="mt-4 space-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <div className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5" />
                      <span>{ev.event_date || "Date not set"}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5" />
                      <span>
                        {ev.start_time ? ev.start_time.slice(0, 5) : "--:--"} ·{" "}
                        {ev.minutes_per_team}m + {ev.gap_minutes}m gap ·{" "}
                        <strong>{ev.total_rounds ?? 1}</strong>{" "}
                        {(ev.total_rounds ?? 1) === 1 ? "Round" : "Rounds"} (Active: R
                        {ev.current_round ?? 1})
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <Link
                    href={`/admin/events/${ev.id}`}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    Manage Event
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleToggleStatus(ev)}
                    title="Archive event"
                    className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <Archive className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteEvent(ev)}
                    title="Delete event"
                    className="rounded-xl border border-red-200 p-2 text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Archived Events */}
      {archivedEvents.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-bold text-slate-700 dark:text-slate-300">
            Archived Events ({archivedEvents.length})
          </h2>
          <div className="grid gap-3 md:grid-cols-3">
            {archivedEvents.map((ev) => (
              <div
                key={ev.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/60"
              >
                <div className="min-w-0">
                  <Link
                    href={`/admin/events/${ev.id}/results`}
                    className="block truncate text-sm font-semibold text-slate-800 hover:underline dark:text-slate-200"
                  >
                    {ev.name}
                  </Link>
                  <span className="text-xs text-slate-500">
                    {ev.event_date || "No date"}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleToggleStatus(ev)}
                    title="Restore to active"
                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteEvent(ev)}
                    title="Delete permanently"
                    className="rounded-lg border border-red-200 bg-white p-1.5 text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:bg-slate-800 dark:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
