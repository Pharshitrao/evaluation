"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { ExternalLink, FileSpreadsheet, Plus, Trash2, Upload } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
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
 * Participant CSV / Excel uploader displaying all spreadsheet columns to Admin and saving extra details for Evaluators.
 */
export function ParticipantUploader({ eventId }: { eventId: string }) {
  const [teams, setTeams] = useState<Team[]>([]);
  const [previewRows, setPreviewRows] = useState<ParsedTeamRow[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [manualTeam, setManualTeam] = useState("");
  const [manualProject, setManualProject] = useState("");
  const [manualMembers, setManualMembers] = useState("");
  const [manualEmail, setManualEmail] = useState("");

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
      setTeams((data ?? []) as Team[]);
    }
    setLoading(false);
  }, [eventId]);

  useEffect(() => {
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
          setTeams((data ?? []) as Team[]);
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [eventId]);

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
    if (!file) return;

    setError(null);
    setSuccess(null);

    try {
      const buffer = await file.arrayBuffer();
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

    const { error: insertErr } = await supabase.from("teams").insert(payload);

    if (insertErr) {
      setError(insertErr.message);
    } else {
      setSuccess(
        `${mode === "replace" ? "Replaced list with" : "Added"} ${payload.length} teams (including all extra Excel columns) from ${fileName ?? "file"}.`
      );
      setPreviewRows([]);
      setFileName(null);
      await loadTeams();
    }
    setImporting(false);
  };

  const handleAddSingleTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTeam.trim()) return;
    setError(null);
    setSuccess(null);

    const supabase = createClient();
    const { error: insertErr } = await supabase.from("teams").insert({
      event_id: eventId,
      team_name: manualTeam.trim(),
      project_title: manualProject.trim() || "Untitled Project",
      members: manualMembers.trim(),
      email: manualEmail.trim(),
      extra_details: {},
    });

    if (insertErr) {
      setError(insertErr.message);
    } else {
      setManualTeam("");
      setManualProject("");
      setManualMembers("");
      setManualEmail("");
      setSuccess("Team added.");
      await loadTeams();
    }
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
      "team name,project,members,email,track,problem statement\nAlpha Coders,AI Study Buddy,Asha; Rohan,alpha@example.com,EdTech,Personalized revision helper\nGreenGrid,Solar Microgrid Tracker,Meera; Kabir,green@example.com,CleanTech,Live solar balancing\n";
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

      {/* File Upload Drop Box */}
      <div className="rounded-2xl border border-dashed border-indigo-300 bg-white p-6 dark:border-indigo-800 dark:bg-slate-900">
        <label className="flex cursor-pointer flex-col items-center justify-center text-center">
          <Upload className="h-8 w-8 text-indigo-600 dark:text-indigo-400" />
          <span className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
            Click to choose a CSV or Excel (.xlsx) file
          </span>
          <span className="mt-1 text-xs text-slate-500">
            Supports .csv, .xlsx, and .xls — all columns in your sheet will be displayed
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
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Preview ({previewRows.length} teams from {fileName})
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => handleSaveImport("add")}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {importing ? "Saving..." : "Add to Existing Teams"}
                </button>
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => handleSaveImport("replace")}
                  className="rounded-xl border border-red-300 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300"
                >
                  Replace All Teams in Event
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
        className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2 lg:grid-cols-5 dark:border-slate-800 dark:bg-slate-900"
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
                {savedExtraColumns.map((col) => (
                  <th key={col} className="px-4 py-3">
                    {col}
                  </th>
                ))}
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
                    <button
                      type="button"
                      onClick={() => handleDeleteTeam(team)}
                      aria-label={`Delete ${team.team_name}`}
                      className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
