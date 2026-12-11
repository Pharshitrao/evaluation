"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  detectSuggestedCompareField,
  getAvailableTeamCompareFields,
  getTeamCompareValue,
} from "@/lib/scheduling/conflictCheck";
import {
  ErrorBanner,
  LoadingSpinner,
  SuccessBanner,
} from "@/components/ui/StatusBanner";
import type { Team } from "@/types/database";

interface ParsedTeamRow {
  team_name: string;
  project_title: string;
  members: string;
  email: string;
  extra_details: Record<string, string>;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x27;/gi, "'")
    .replace(/&#39;/g, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function normalizeHeader(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

const CORE_TEAM_KEYS = new Set(["teamname", "team", "name"]);
const CORE_PROJECT_KEYS = new Set([
  "project",
  "projecttitle",
  "projectname",
  "title",
]);
const CORE_MEMBER_KEYS = new Set(["members", "teammembers", "participants"]);
const CORE_EMAIL_KEYS = new Set(["email", "contactemail", "teamemail"]);

function mapSpreadsheetRow(raw: Record<string, unknown>): ParsedTeamRow | null {
  let teamName = "";
  let projectTitle = "";
  let members = "";
  let email = "";
  const extraDetails: Record<string, string> = {};

  for (const [rawKey, rawVal] of Object.entries(raw)) {
    const cleanKey = rawKey.trim();
    const val = decodeHtmlEntities(String(rawVal ?? "").trim());
    const norm = normalizeHeader(cleanKey);

    if (!cleanKey || cleanKey.startsWith("__EMPTY")) continue;

    if (!teamName && CORE_TEAM_KEYS.has(norm)) {
      teamName = val;
    } else if (!projectTitle && CORE_PROJECT_KEYS.has(norm)) {
      projectTitle = val;
    } else if (!members && CORE_MEMBER_KEYS.has(norm)) {
      members = val;
    } else if (!email && CORE_EMAIL_KEYS.has(norm)) {
      email = val;
    } else if (val !== "") {
      extraDetails[cleanKey] = val;
    }
  }

  if (!teamName) return null;

  return {
    team_name: teamName,
    project_title: projectTitle || "Untitled Project",
    members,
    email,
    extra_details: extraDetails,
  };
}

function renderCellValue(val: string) {
  if (/^https?:\/\//i.test(val)) {
    return (
      <a
        href={val}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-indigo-600 hover:underline dark:text-indigo-400"
      >
        <span className="max-w-[180px] truncate">{val}</span>
        <ExternalLink className="h-3 w-3 shrink-0" />
      </a>
    );
  }
  return val || "—";
}

/**
 * Participant CSV / Excel uploader with configurable compare field (for evaluator conflict checks) and team editor.
 */
export function ParticipantUploader({
  eventId,
  initialConflictField = "",
  initialTeams,
}: {
  eventId: string;
  initialConflictField?: string;
  initialTeams?: Team[];
}) {
  const router = useRouter();
  const [teams, setTeams] = useState<Team[]>(initialTeams ?? []);
  const [previewRows, setPreviewRows] = useState<ParsedTeamRow[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  const [loading, setLoading] = useState(initialTeams === undefined);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [savedConflictField, setSavedConflictField] = useState(initialConflictField);
  const [draftConflictField, setDraftConflictField] = useState(
    () =>
      initialConflictField ||
      (initialTeams ? detectSuggestedCompareField(initialTeams) : "")
  );
  const [editingCompareField, setEditingCompareField] = useState(!initialConflictField);
  const [savingCompareField, setSavingCompareField] = useState(false);

  const [manualTeam, setManualTeam] = useState("");
  const [manualProject, setManualProject] = useState("");
  const [manualMembers, setManualMembers] = useState("");
  const [manualEmail, setManualEmail] = useState("");
  const [manualCompareVal, setManualCompareVal] = useState("");

  // Edit single team modal
  const [editingTeam, setEditingTeam] = useState<Team | null>(null);
  const [editTeamName, setEditTeamName] = useState("");
  const [editProjectTitle, setEditProjectTitle] = useState("");
  const [editMembers, setEditMembers] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editCompareVal, setEditCompareVal] = useState("");
  const [savingTeamEdit, setSavingTeamEdit] = useState(false);

  const loadTeams = useCallback(async () => {
    const supabase = createClient();
    const { data, error: fetchErr } = await supabase
      .from("teams")
      .select("*")
      .eq("event_id", eventId)
      .order("created_at", { ascending: true });

    if (fetchErr) {
      setError(fetchErr.message);
    } else {
      const loaded = (data ?? []) as Team[];
      setTeams(loaded);
      setDraftConflictField((prev) =>
        prev || detectSuggestedCompareField(loaded) || "College / Organization"
      );
    }
    setLoading(false);
  }, [eventId]);

  useEffect(() => {
    if (initialTeams !== undefined) return;
    let active = true;
    const supabase = createClient();
    supabase
      .from("teams")
      .select("*")
      .eq("event_id", eventId)
      .order("created_at", { ascending: true })
      .then(({ data, error: fetchErr }) => {
        if (!active) return;
        if (fetchErr) {
          setError(fetchErr.message);
        } else {
          const loaded = (data ?? []) as Team[];
          setTeams(loaded);
          if (!initialConflictField) {
            const suggested = detectSuggestedCompareField(loaded);
            if (suggested) {
              setDraftConflictField(suggested);
            }
          }
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [eventId, initialConflictField, initialTeams]);

  const availableCompareFields = useMemo(
    () => getAvailableTeamCompareFields(teams),
    [teams]
  );

  const activeCompareField =
    savedConflictField || detectSuggestedCompareField(teams) || "College / Organization";

  const previewExtraColumns = useMemo(() => {
    const cols = new Set<string>();
    for (const row of previewRows) {
      for (const k of Object.keys(row.extra_details)) cols.add(k);
    }
    return Array.from(cols);
  }, [previewRows]);

  const savedExtraColumns = useMemo(() => {
    const cols = new Set<string>();
    for (const team of teams) {
      for (const k of Object.keys(team.extra_details ?? {})) cols.add(k);
    }
    return Array.from(cols);
  }, [teams]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setError(null);
    setSuccess(null);
    setFileName(file.name);

    try {
      const [XLSX, buffer] = await Promise.all([import("xlsx"), file.arrayBuffer()]);
      const workbook = XLSX.read(buffer, { type: "array" });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, {
        defval: "",
      });

      const parsed = rawRows
        .map(mapSpreadsheetRow)
        .filter((row): row is ParsedTeamRow => row !== null);

      if (parsed.length === 0) {
        setError(
          "No valid teams found. Make sure your file has a 'team name' (or 'team') column along with your other columns."
        );
        setPreviewRows([]);
        return;
      }

      setFileName(file.name);
      setPreviewRows(parsed);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not read CSV or Excel file."
      );
    }
  };

  const handleSaveImport = async (mode: "add" | "replace") => {
    if (previewRows.length === 0) return;

    if (mode === "replace" && teams.length > 0) {
      const confirmed = window.confirm(
        `Replace all ${teams.length} existing teams in this event? This will also clear any assigned slots and scores for those teams.`
      );
      if (!confirmed) return;
    }

    setImporting(true);
    setError(null);
    setSuccess(null);

    const supabase = createClient();

    if (mode === "replace") {
      const { error: delErr } = await supabase
        .from("teams")
        .delete()
        .eq("event_id", eventId);

      if (delErr) {
        setError(delErr.message);
        setImporting(false);
        return;
      }
    }

    const payload = previewRows.map((row) => ({
      event_id: eventId,
      team_name: row.team_name,
      project_title: row.project_title,
      members: row.members,
      email: row.email,
      extra_details: row.extra_details,
    }));

    const { data: insertedRows, error: insertErr } = await supabase
      .from("teams")
      .insert(payload)
      .select("*");

    if (insertErr) {
      setError(insertErr.message);
    } else {
      const savedRows = (insertedRows ?? []) as Team[];
      if (mode === "replace") {
        setTeams(savedRows);
      } else if (savedRows.length > 0) {
        setTeams((prev) => [...prev, ...savedRows]);
      }
      setSuccess(
        `Confirmed and saved ${payload.length} teams from ${fileName ?? "file"}!`
      );
      setPreviewRows([]);
      setFileName(null);
      await loadTeams();
      router.refresh();
    }
    setImporting(false);
  };

  const isCoreFieldName = (fieldName: string) =>
    ["team_name", "team name", "project_title", "project", "members", "email"].includes(
      fieldName.trim().toLowerCase()
    );

  const handleSaveCompareField = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = draftConflictField.trim();
    if (!cleaned) {
      setError("Enter or select a field name to compare with evaluators.");
      return;
    }

    setSavingCompareField(true);
    setError(null);
    setSuccess(null);

    const supabase = createClient();
    const { error: updErr } = await supabase
      .from("events")
      .update({ conflict_field_key: cleaned })
      .eq("id", eventId);

    if (updErr) {
      setError(
        `${updErr.message} (Make sure supabase/06_conflict_check.sql has been run in Supabase SQL Editor.)`
      );
    } else {
      setSavedConflictField(cleaned);
      setEditingCompareField(false);
      setSuccess(
        `Saved "${cleaned}" as the comparison field! Evaluators page and Schedule will use "${cleaned}" to prevent same-college/organization assignments.`
      );
    }
    setSavingCompareField(false);
  };

  const handleAddSingleTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTeam.trim()) return;
    setError(null);
    setSuccess(null);

    const extra: Record<string, string> = {};
    if (manualCompareVal.trim() && !isCoreFieldName(activeCompareField)) {
      extra[activeCompareField] = manualCompareVal.trim();
    }

    const supabase = createClient();
    const { error: insertErr } = await supabase.from("teams").insert({
      event_id: eventId,
      team_name: manualTeam.trim(),
      project_title: manualProject.trim() || "Untitled Project",
      members: manualMembers.trim(),
      email: manualEmail.trim(),
      extra_details: extra,
    });

    if (insertErr) {
      setError(insertErr.message);
    } else {
      setManualTeam("");
      setManualProject("");
      setManualMembers("");
      setManualEmail("");
      setManualCompareVal("");
      setSuccess("Team added.");
      await loadTeams();
    }
  };

  const openEditTeam = (team: Team) => {
    setEditingTeam(team);
    setEditTeamName(team.team_name);
    setEditProjectTitle(team.project_title);
    setEditMembers(team.members);
    setEditEmail(team.email);
    setEditCompareVal(getTeamCompareValue(team, activeCompareField));
    setError(null);
  };

  const handleSaveTeamEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTeam || !editTeamName.trim()) return;

    setSavingTeamEdit(true);
    setError(null);
    setSuccess(null);

    const updatedExtras: Record<string, string> = {
      ...(editingTeam.extra_details ?? {}),
    };

    if (!isCoreFieldName(activeCompareField)) {
      const existingKey = Object.keys(updatedExtras).find(
        (k) => k.trim().toLowerCase() === activeCompareField.trim().toLowerCase()
      );
      const targetKey = existingKey ?? activeCompareField;
      if (editCompareVal.trim()) {
        updatedExtras[targetKey] = editCompareVal.trim();
      } else {
        delete updatedExtras[targetKey];
      }
    }

    const supabase = createClient();
    const { error: updErr } = await supabase
      .from("teams")
      .update({
        team_name: editTeamName.trim(),
        project_title: editProjectTitle.trim() || "Untitled Project",
        members: editMembers.trim(),
        email: editEmail.trim(),
        extra_details: updatedExtras,
      })
      .eq("id", editingTeam.id);

    if (updErr) {
      setError(updErr.message);
    } else {
      setSuccess(`Updated "${editTeamName.trim()}".`);
      setEditingTeam(null);
      await loadTeams();
    }
    setSavingTeamEdit(false);
  };

  const handleDeleteTeam = async (team: Team) => {
    const ok = window.confirm(`Remove team "${team.team_name}"?`);
    if (!ok) return;
    const supabase = createClient();
    const { error: delErr } = await supabase.from("teams").delete().eq("id", team.id);
    if (delErr) {
      setError(delErr.message);
    } else {
      await loadTeams();
    }
  };

  const handleDownloadTemplate = () => {
    const csv =
      "team name,project,members,email,college name,track,problem statement\nAlpha Coders,AI Study Buddy,Asha; Rohan,alpha@example.com,RV College of Engineering,EdTech,Personalized revision helper\nGreenGrid,Solar Microgrid Tracker,Meera; Kabir,green@example.com,PES College of Engineering,CleanTech,Live solar balancing\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "hackeval-participants-sample.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Participant Teams ({teams.length})
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Upload a <strong>.csv</strong> or <strong>.xlsx</strong> file. Core fields (
            <code>team name</code>, <code>project</code>, <code>members</code>,{" "}
            <code>email</code>) plus <strong>all extra columns</strong> in your Excel sheet
            are saved and shown to evaluators.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadTemplate}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
          Download Sample CSV
        </button>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {/* Compare Field Setting for Evaluator Conflict Check */}
      <section className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-5 shadow-sm dark:border-indigo-900/60 dark:bg-indigo-950/20">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <ShieldCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Compare Field with Evaluators (Conflict-of-Interest Check)
            </h3>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              Choose which Participant Teams column (such as{" "}
              <strong>COLLEGE NAME</strong> or <strong>Organization</strong>) should be
              compared against Evaluators when assigning judging slots. The Evaluators
              page will automatically prompt for this same field.
            </p>
          </div>

          {!editingCompareField && (
            <button
              type="button"
              onClick={() => {
                setDraftConflictField(activeCompareField);
                setEditingCompareField(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-700 dark:bg-slate-900 dark:text-indigo-300"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit Compare Field
            </button>
          )}
        </div>

        {editingCompareField ? (
          <form
            onSubmit={handleSaveCompareField}
            className="mt-3 flex flex-wrap items-center gap-2.5"
          >
            {availableCompareFields.length > 0 && (
              <select
                value={
                  availableCompareFields.includes(draftConflictField)
                    ? draftConflictField
                    : "__custom__"
                }
                onChange={(e) => {
                  if (e.target.value !== "__custom__") {
                    setDraftConflictField(e.target.value);
                  }
                }}
                aria-label="Choose uploaded team column to compare"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                {availableCompareFields.map((col) => (
                  <option key={col} value={col}>
                    Column: {col}
                  </option>
                ))}
                <option value="Team Name">Built-in: Team Name</option>
                <option value="Members">Built-in: Members</option>
                <option value="__custom__">Custom column / label...</option>
              </select>
            )}

            <input
              type="text"
              value={draftConflictField}
              onChange={(e) => setDraftConflictField(e.target.value)}
              placeholder="e.g. COLLEGE NAME or Organization"
              className="min-w-[220px] flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium outline-none focus:border-indigo-500 sm:max-w-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />

            <button
              type="submit"
              disabled={savingCompareField}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              {savingCompareField ? "Saving..." : "Save Compare Field"}
            </button>

            {savedConflictField && (
              <button
                type="button"
                onClick={() => setEditingCompareField(false)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                Cancel
              </button>
            )}
          </form>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400">
              Currently comparing Evaluators against Participant column:
            </span>
            <span className="rounded-full bg-indigo-600 px-3 py-0.5 font-bold text-white">
              {activeCompareField}
            </span>
          </div>
        )}
      </section>

      {/* File Upload Drop Box */}
      <div className="rounded-2xl border border-dashed border-indigo-300 bg-white p-6 dark:border-indigo-800 dark:bg-slate-900">
        <label className="flex cursor-pointer flex-col items-center justify-center text-center">
          <Upload className="h-8 w-8 text-indigo-600 dark:text-indigo-400" />
          <span className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
            {fileName
              ? `Selected file: ${fileName} (click to choose another)`
              : "Click to choose a CSV or Excel (.xlsx) file"}
          </span>
          <span className="mt-1 text-xs text-slate-500">
            Step 1: Choose .csv / .xlsx file → Step 2: Review preview &amp; click Confirm &amp; Upload
          </span>
          <input
            type="file"
            accept=".csv,.xlsx,.xls"
            onChange={handleFileChange}
            className="hidden"
          />
        </label>

        {previewRows.length > 0 && (
          <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-900/60 dark:bg-emerald-950/30">
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Ready to upload: {previewRows.length} teams from {fileName}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Review the table below, then click <strong>Confirm &amp; Upload Teams</strong> to save.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => handleSaveImport("add")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  {importing ? "Uploading..." : "Confirm & Upload Teams"}
                </button>
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => handleSaveImport("replace")}
                  className="rounded-xl border border-red-300 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300"
                >
                  Replace All Teams
                </button>
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => {
                    setPreviewRows([]);
                    setFileName(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel
                </button>
              </div>
            </div>

            <div className="mt-3 max-h-72 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 dark:bg-slate-950 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2">Team Name</th>
                    <th className="px-3 py-2">Project</th>
                    <th className="px-3 py-2">Members</th>
                    <th className="px-3 py-2">Email</th>
                    {previewExtraColumns.map((col) => (
                      <th key={col} className="px-3 py-2">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {previewRows.map((row, idx) => (
                    <tr key={`${row.team_name}-${idx}`}>
                      <td className="px-3 py-2 font-medium">{row.team_name}</td>
                      <td className="px-3 py-2">{row.project_title}</td>
                      <td className="px-3 py-2">{row.members || "—"}</td>
                      <td className="px-3 py-2">{row.email || "—"}</td>
                      {previewExtraColumns.map((col) => (
                        <td key={col} className="max-w-xs px-3 py-2">
                          {renderCellValue(row.extra_details[col] ?? "")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Add Single Team Manually */}
      <form
        onSubmit={handleAddSingleTeam}
        className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2 lg:grid-cols-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <input
          type="text"
          required
          value={manualTeam}
          onChange={(e) => setManualTeam(e.target.value)}
          placeholder="Team name *"
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
        <input
          type="text"
          value={manualProject}
          onChange={(e) => setManualProject(e.target.value)}
          placeholder="Project title"
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
        <input
          type="text"
          value={manualMembers}
          onChange={(e) => setManualMembers(e.target.value)}
          placeholder="Members"
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
        <input
          type="email"
          value={manualEmail}
          onChange={(e) => setManualEmail(e.target.value)}
          placeholder="Team email"
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
        {!isCoreFieldName(activeCompareField) && (
          <input
            type="text"
            value={manualCompareVal}
            onChange={(e) => setManualCompareVal(e.target.value)}
            placeholder={activeCompareField}
            aria-label={activeCompareField}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        )}
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" />
          Add Team
        </button>
      </form>

      {/* Saved Teams Table */}
      {loading ? (
        <LoadingSpinner label="Loading teams..." />
      ) : teams.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
          No participant teams uploaded for this event yet.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">Team Name</th>
                <th className="px-4 py-3">Project</th>
                <th className="px-4 py-3">Members</th>
                <th className="px-4 py-3">Email</th>
                {savedExtraColumns.map((col) => {
                  const isCompareCol =
                    col.trim().toLowerCase() === activeCompareField.trim().toLowerCase();
                  return (
                    <th key={col} className="px-4 py-3">
                      <span>{col}</span>
                      {isCompareCol && (
                        <span className="ml-1.5 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold normal-case text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
                          Compare
                        </span>
                      )}
                    </th>
                  );
                })}
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {teams.map((team, idx) => (
                <tr key={team.id} className="align-top">
                  <td className="px-4 py-3 text-xs text-slate-500">{idx + 1}</td>
                  <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                    {decodeHtmlEntities(team.team_name)}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                    {decodeHtmlEntities(team.project_title)}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                    {team.members ? decodeHtmlEntities(team.members) : "—"}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                    {team.email || "—"}
                  </td>
                  {savedExtraColumns.map((col) => (
                    <td
                      key={col}
                      className="max-w-xs px-4 py-3 text-xs text-slate-600 dark:text-slate-300"
                    >
                      {renderCellValue(team.extra_details?.[col] ?? "")}
                    </td>
                  ))}
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditTeam(team)}
                        aria-label={`Edit ${team.team_name}`}
                        className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTeam(team)}
                        aria-label={`Delete ${team.team_name}`}
                        className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Edit Team Modal */}
      {editingTeam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Edit Team Details
              </h3>
              <button
                type="button"
                onClick={() => setEditingTeam(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTeamEdit} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-500">
                  Team Name *
                </label>
                <input
                  type="text"
                  required
                  value={editTeamName}
                  onChange={(e) => setEditTeamName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-500">
                  Project Title
                </label>
                <input
                  type="text"
                  value={editProjectTitle}
                  onChange={(e) => setEditProjectTitle(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-500">
                  Members
                </label>
                <input
                  type="text"
                  value={editMembers}
                  onChange={(e) => setEditMembers(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-500">
                  Email
                </label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              {!isCoreFieldName(activeCompareField) && (
                <div>
                  <label className="block text-xs font-semibold uppercase text-indigo-600 dark:text-indigo-400">
                    {activeCompareField} (Compare Field)
                  </label>
                  <input
                    type="text"
                    value={editCompareVal}
                    onChange={(e) => setEditCompareVal(e.target.value)}
                    placeholder={`Enter ${activeCompareField}`}
                    className="mt-1 w-full rounded-xl border border-indigo-300 bg-white px-3 py-2 text-sm dark:border-indigo-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingTeam(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingTeamEdit}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  {savingTeamEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
