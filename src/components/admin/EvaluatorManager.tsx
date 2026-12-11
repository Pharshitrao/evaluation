"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Building2,
  ExternalLink,
  Layers,
  Link2,
  Plus,
  Save,
  Trash2,
  UserPlus,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  ErrorBanner,
  LoadingSpinner,
  SuccessBanner,
} from "@/components/ui/StatusBanner";
import type { EvaluatorProfile } from "@/types/database";

/**
 * Admin component to add, update organization & meeting links, and remove evaluators for an event.
 */
export function EvaluatorManager({
  eventId,
  initialEvaluators,
}: {
  eventId: string;
  initialEvaluators?: EvaluatorProfile[];
}) {
  const [evaluators, setEvaluators] = useState<EvaluatorProfile[]>(
    initialEvaluators ?? []
  );
  const [loading, setLoading] = useState(initialEvaluators === undefined);
  const [submitting, setSubmitting] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [organization, setOrganization] = useState("");
  const [panelGroup, setPanelGroup] = useState("");
  const [meetingLink, setMeetingLink] = useState("");
  const [groupingBusy, setGroupingBusy] = useState(false);

  const loadEvaluators = useCallback(async () => {
    const supabase = createClient();
    const { data, error: fetchErr } = await supabase
      .from("evaluators")
      .select("*")
      .eq("event_id", eventId)
      .order("created_at", { ascending: true });

    if (fetchErr) {
      setError(fetchErr.message);
    } else {
      setEvaluators((data ?? []) as EvaluatorProfile[]);
    }
    setLoading(false);
  }, [eventId]);

  useEffect(() => {
    if (initialEvaluators !== undefined) return;
    let active = true;
    const supabase = createClient();
    supabase
      .from("evaluators")
      .select("*")
      .eq("event_id", eventId)
      .order("created_at", { ascending: true })
      .then(({ data, error: fetchErr }) => {
        if (!active) return;
        if (fetchErr) {
          setError(fetchErr.message);
        } else {
          setEvaluators((data ?? []) as EvaluatorProfile[]);
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [eventId, initialEvaluators]);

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
          panelGroup,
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
        setPanelGroup("");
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
          panelGroup: ev.panel_group ?? "",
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

  const handleBatchAssignGroups = async (groupSize: number) => {
    if (evaluators.length === 0) return;
    setGroupingBusy(true);
    setError(null);
    setSuccess(null);

    const updated = evaluators.map((ev, idx) => ({
      ...ev,
      panel_group:
        groupSize > 0 ? `Panel ${Math.floor(idx / groupSize) + 1}` : "",
    }));
    setEvaluators(updated);

    try {
      await Promise.all(
        updated.map(async (ev) => {
          const res = await fetch("/api/admin/evaluators", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: ev.id,
              name: ev.name,
              organization: ev.organization ?? "",
              panelGroup: ev.panel_group ?? "",
              meetingLink: ev.meeting_link,
            }),
          });
          if (!res.ok) {
            const d = await res.json();
            throw new Error(d.error ?? "Failed to update group.");
          }
        })
      );
      setSuccess(
        groupSize > 0
          ? `Grouped ${updated.length} evaluators into panels of ${groupSize}. Each evaluator keeps their own individual login.`
          : "Cleared panel groups from all evaluators."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save panel groups.");
    } finally {
      setGroupingBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Event Evaluators ({evaluators.length})
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Every evaluator gets their own separate login email &amp; password. You can
          optionally assign evaluators into <strong>Panel Groups</strong> (e.g. 3
          evaluators per panel) so they evaluate assigned teams together.
        </p>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {/* Add Evaluator Form */}
      <form
        onSubmit={handleCreateEvaluator}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
          <UserPlus className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          Add Evaluator
        </h3>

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
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Organization / Company / College (Optional)
            </label>
            <input
              type="text"
              value={organization}
              onChange={(e) => setOrganization(e.target.value)}
              placeholder="e.g. Google, Infosys, VVCE, or Independent"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Panel / Group (Optional — e.g. Panel 1)
            </label>
            <input
              type="text"
              value={panelGroup}
              onChange={(e) => setPanelGroup(e.target.value)}
              placeholder="e.g. Panel 1 (for 3-judge panels)"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                Google Meet / Online Meeting Link
              </label>
              <a
                href="https://meet.google.com/new"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
              >
                <ExternalLink className="h-3 w-3" />
                Create New Google Meet
              </a>
            </div>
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
          {evaluators.length >= 2 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-purple-200 bg-purple-50/50 p-4 dark:border-purple-900/50 dark:bg-purple-950/20">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-purple-800 dark:text-purple-300">
                  <Layers className="h-4 w-4" />
                  Panel Groups (Optional — Keeps Separate Evaluator Logins)
                </p>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                  {(() => {
                    const groups = new Map<string, number>();
                    for (const ev of evaluators) {
                      const g = (ev.panel_group ?? "").trim();
                      if (g) groups.set(g, (groups.get(g) ?? 0) + 1);
                    }
                    if (groups.size === 0) {
                      return "No panel groups set yet. Type a group name on each evaluator or auto-group below.";
                    }
                    return Array.from(groups.entries())
                      .map(([g, count]) => `${g}: ${count} evaluator${count > 1 ? "s" : ""}`)
                      .join(" · ");
                  })()}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {evaluators.length >= 3 && (
                  <button
                    type="button"
                    disabled={groupingBusy}
                    onClick={() => handleBatchAssignGroups(3)}
                    className="rounded-xl bg-purple-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-purple-700 disabled:opacity-50"
                  >
                    {groupingBusy ? "Saving..." : "Group in 3s (Panel of 3)"}
                  </button>
                )}
                <button
                  type="button"
                  disabled={groupingBusy}
                  onClick={() => handleBatchAssignGroups(2)}
                  className="rounded-xl border border-purple-300 bg-white px-3 py-1.5 text-xs font-semibold text-purple-700 hover:bg-purple-50 disabled:opacity-50 dark:border-purple-800 dark:bg-slate-900 dark:text-purple-300"
                >
                  Group in 2s
                </button>
                <button
                  type="button"
                  disabled={groupingBusy}
                  onClick={() => handleBatchAssignGroups(0)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  Clear Groups
                </button>
              </div>
            </div>
          )}

          {evaluators.map((ev) => (
            <div
              key={ev.id}
              className="grid items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:grid-cols-[1fr_1fr_0.85fr_1fr_1.15fr_auto] dark:border-slate-800 dark:bg-slate-900"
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

              <div className="flex items-center gap-1.5">
                <Layers className="h-4 w-4 shrink-0 text-purple-500" />
                <input
                  type="text"
                  value={ev.panel_group ?? ""}
                  onChange={(e) =>
                    setEvaluators((prev) =>
                      prev.map((item) =>
                        item.id === ev.id
                          ? { ...item, panel_group: e.target.value }
                          : item
                      )
                    )
                  }
                  placeholder="Panel / Group"
                  aria-label={`Panel group for ${ev.name}`}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-purple-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 shrink-0 text-slate-400" />
                <input
                  type="text"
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
                  placeholder="Organization / College (optional)"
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
