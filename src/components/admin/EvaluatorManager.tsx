"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Building2,
  ExternalLink,
  Link2,
  Plus,
  Save,
  Trash2,
  UserPlus,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  detectSuggestedCompareField,
  getTeamCompareValue,
} from "@/lib/scheduling/conflictCheck";
import {
  ErrorBanner,
  LoadingSpinner,
  SuccessBanner,
} from "@/components/ui/StatusBanner";
import type { EvaluatorProfile, Team } from "@/types/database";

/**
 * Admin component to add, update organization & meeting links, and remove evaluators for an event.
 */
export function EvaluatorManager({
  eventId,
  conflictFieldKey = "",
}: {
  eventId: string;
  conflictFieldKey?: string;
}) {
  const [evaluators, setEvaluators] = useState<EvaluatorProfile[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [organization, setOrganization] = useState("");
  const [meetingLink, setMeetingLink] = useState("");

  const loadEvaluators = useCallback(async () => {
    const supabase = createClient();
    const [evalRes, teamRes] = await Promise.all([
      supabase
        .from("evaluators")
        .select("*")
        .eq("event_id", eventId)
        .order("created_at", { ascending: true }),
      supabase
        .from("teams")
        .select("id, event_id, team_name, project_title, members, email, extra_details, created_at")
        .eq("event_id", eventId),
    ]);

    if (evalRes.error) {
      setError(evalRes.error.message);
    } else {
      setEvaluators((evalRes.data ?? []) as EvaluatorProfile[]);
    }
    setTeams((teamRes.data ?? []) as Team[]);
    setLoading(false);
  }, [eventId]);

  useEffect(() => {
    let active = true;
    const supabase = createClient();
    Promise.all([
      supabase
        .from("evaluators")
        .select("*")
        .eq("event_id", eventId)
        .order("created_at", { ascending: true }),
      supabase
        .from("teams")
        .select("id, event_id, team_name, project_title, members, email, extra_details, created_at")
        .eq("event_id", eventId),
    ]).then(([evalRes, teamRes]) => {
      if (!active) return;
      if (evalRes.error) {
        setError(evalRes.error.message);
      } else {
        setEvaluators((evalRes.data ?? []) as EvaluatorProfile[]);
      }
      setTeams((teamRes.data ?? []) as Team[]);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [eventId]);

  const resolvedCompareField = useMemo(
    () =>
      conflictFieldKey ||
      detectSuggestedCompareField(teams) ||
      "College / Organization",
    [conflictFieldKey, teams]
  );

  const orgSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const t of teams) {
      const val = getTeamCompareValue(t, conflictFieldKey || detectSuggestedCompareField(teams));
      if (val) set.add(val);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [conflictFieldKey, teams]);

  const handleCreateEvaluator = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch("/api/admin/evaluators", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId,
          name,
          email,
          password,
          organization,
          meetingLink,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? "Could not add evaluator.");
      } else {
        setName("");
        setEmail("");
        setPassword("");
        setOrganization("");
        setMeetingLink("");
        setSuccess(
          `Evaluator "${data.evaluator.name}" created! Share their email and password so they can sign in at Evaluator Login.`
        );
        await loadEvaluators();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateEvaluator = async (ev: EvaluatorProfile) => {
    setSavingId(ev.id);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch("/api/admin/evaluators", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: ev.id,
          name: ev.name,
          organization: ev.organization ?? "",
          meetingLink: ev.meeting_link,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not update evaluator.");
      } else {
        setSuccess(`Updated "${ev.name}".`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteEvaluator = async (ev: EvaluatorProfile) => {
    const ok = window.confirm(
      `Remove evaluator "${ev.name}" from this event? Their assigned slots will also be removed.`
    );
    if (!ok) return;

    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/admin/evaluators?id=${encodeURIComponent(ev.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not remove evaluator.");
      } else {
        setSuccess(`Removed "${ev.name}".`);
        await loadEvaluators();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Event Evaluators ({evaluators.length})
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Add judges for this event with their login credentials and online meeting link
          (Google Meet, Zoom, Teams, etc.).
        </p>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {/* Shared datalist populated from Participant Teams' configured Compare Field */}
      <datalist id="team-org-suggestions">
        {orgSuggestions.map((val) => (
          <option key={val} value={val} />
        ))}
      </datalist>

      {/* Add Evaluator Form */}
      <form
        onSubmit={handleCreateEvaluator}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <UserPlus className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            Add Evaluator
          </h3>
          <Link
            href={`/admin/events/${eventId}/participants`}
            className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
          >
            Compare field: {resolvedCompareField} (Change in Participant Teams →)
          </Link>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Full Name *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Dr. Priya Sharma"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Email *
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="judge1@example.com"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Password (min 6 chars) *
            </label>
            <input
              type="text"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Temporary password"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
              Organizer / {resolvedCompareField}
            </label>
            <input
              type="text"
              list="team-org-suggestions"
              value={organization}
              onChange={(e) => setOrganization(e.target.value)}
              placeholder={
                orgSuggestions[0]
                  ? `e.g. ${orgSuggestions[0]}`
                  : "e.g. Vidyavardhaka College of Engineering"
              }
              className="mt-1.5 w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-indigo-900 dark:bg-slate-950 dark:text-white"
            />
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Matched against teams&apos; <strong>{resolvedCompareField}</strong> when
              distributing slots. Multiple aliases separated by comma (e.g.{" "}
              <code>VVCE, Vidyavardhaka College of Engineering</code>).
            </p>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Online Meeting Link
            </label>
            <input
              type="url"
              value={meetingLink}
              onChange={(e) => setMeetingLink(e.target.value)}
              placeholder="https://meet.google.com/abc-defg-hij"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          {submitting ? "Creating Evaluator..." : "Add Evaluator"}
        </button>
      </form>

      {/* Evaluators List */}
      {loading ? (
        <LoadingSpinner label="Loading evaluators..." />
      ) : evaluators.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
          No evaluators added for this event yet.
        </div>
      ) : (
        <div className="space-y-3">
          {evaluators.map((ev) => (
            <div
              key={ev.id}
              className="grid items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:grid-cols-[1fr_1fr_1.1fr_1.3fr_auto] dark:border-slate-800 dark:bg-slate-900"
            >
              <input
                type="text"
                value={ev.name}
                onChange={(e) =>
                  setEvaluators((prev) =>
                    prev.map((item) =>
                      item.id === ev.id ? { ...item, name: e.target.value } : item
                    )
                  )
                }
                aria-label="Evaluator name"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />

              <div className="truncate text-sm text-slate-600 dark:text-slate-300">
                {ev.email}
              </div>

              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 shrink-0 text-indigo-500" />
                <input
                  type="text"
                  list="team-org-suggestions"
                  value={ev.organization ?? ""}
                  onChange={(e) =>
                    setEvaluators((prev) =>
                      prev.map((item) =>
                        item.id === ev.id
                          ? { ...item, organization: e.target.value }
                          : item
                      )
                    )
                  }
                  placeholder={`Organizer / ${resolvedCompareField}`}
                  aria-label={`Organization for ${ev.name}`}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div className="flex items-center gap-2">
                <Link2 className="h-4 w-4 shrink-0 text-slate-400" />
                <input
                  type="url"
                  value={ev.meeting_link}
                  onChange={(e) =>
                    setEvaluators((prev) =>
                      prev.map((item) =>
                        item.id === ev.id
                          ? { ...item, meeting_link: e.target.value }
                          : item
                      )
                    )
                  }
                  placeholder="https://meet.google.com/..."
                  aria-label={`Meeting link for ${ev.name}`}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                {ev.meeting_link && (
                  <a
                    href={ev.meeting_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open meeting link"
                    className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                )}
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => handleUpdateEvaluator(ev)}
                  disabled={savingId === ev.id}
                  className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-700"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingId === ev.id ? "Saving..." : "Save"}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteEvaluator(ev)}
                  aria-label={`Remove ${ev.name}`}
                  className="rounded-xl border border-red-200 p-2 text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
