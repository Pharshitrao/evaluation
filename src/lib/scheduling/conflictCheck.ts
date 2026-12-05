import type { EvaluatorProfile, Team } from "@/types/database";

const SUGGESTED_HEADER_PATTERNS = [
  "collegename",
  "college",
  "institution",
  "institute",
  "organization",
  "organisation",
  "company",
  "university",
  "affiliation",
  "org",
];

const GENERIC_ORG_WORDS = new Set([
  "of",
  "and",
  "the",
  "for",
  "in",
  "at",
  "on",
  "to",
  "by",
  "college",
  "colleges",
  "engineering",
  "institute",
  "institution",
  "university",
  "school",
  "academy",
  "technology",
  "technological",
  "tech",
  "science",
  "sciences",
  "management",
  "studies",
  "research",
  "center",
  "centre",
  "group",
  "india",
  "pvt",
  "ltd",
  "inc",
  "llc",
  "private",
  "limited",
]);

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractOrgAliases(raw: string): string[] {
  if (!raw || !raw.trim()) return [];
  const aliases = new Set<string>();

  // Extract parenthetical aliases like "PES College of Engineering (PESCE)"
  const parenRegex = /\(([^)]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = parenRegex.exec(raw)) !== null) {
    const inside = match[1].trim();
    if (inside.length >= 2) aliases.add(inside);
  }

  const withoutParens = raw.replace(/\([^)]*\)/g, " ");
  for (const part of withoutParens.split(/[,;/|]+/)) {
    const cleaned = part.trim();
    if (cleaned.length >= 2) aliases.add(cleaned);
  }

  // Also keep full normalized string in case punctuation separated part of one org name
  if (raw.trim().length >= 2) aliases.add(raw.trim());

  return Array.from(aliases);
}

function extractInitialisms(phrase: string): string[] {
  const rawWords = phrase
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);

  const meaningful = rawWords.filter(
    (w) => !["of", "and", "the", "for", "in", "at"].includes(w.toLowerCase())
  );
  if (meaningful.length < 2) return [];

  const firstLetters = meaningful.map((w) => w[0].toLowerCase()).join("");
  const expanded = meaningful
    .map((w) => {
      if (w.length <= 4 && w === w.toUpperCase() && /^[A-Z0-9]+$/.test(w)) {
        return w.toLowerCase();
      }
      return w[0].toLowerCase();
    })
    .join("");

  return Array.from(new Set([firstLetters, expanded])).filter((c) => c.length >= 3);
}

/**
 * Lists all column keys found in teams' uploaded extra_details, putting likely College/Org fields first.
 */
export function getAvailableTeamCompareFields(teams: Team[]): string[] {
  const keys = new Set<string>();
  for (const t of teams) {
    for (const k of Object.keys(t.extra_details ?? {})) {
      if (k.trim()) keys.add(k.trim());
    }
  }

  const extraList = Array.from(keys).sort((a, b) => {
    const aNorm = normalizeKey(a);
    const bNorm = normalizeKey(b);
    const aScore = SUGGESTED_HEADER_PATTERNS.findIndex((p) => aNorm.includes(p));
    const bScore = SUGGESTED_HEADER_PATTERNS.findIndex((p) => bNorm.includes(p));
    if (aScore !== -1 && bScore === -1) return -1;
    if (bScore !== -1 && aScore === -1) return 1;
    if (aScore !== -1 && bScore !== -1 && aScore !== bScore) return aScore - bScore;
    return a.localeCompare(b);
  });

  return extraList;
}

/**
 * Picks the most likely College/Organization column name from uploaded teams.
 */
export function detectSuggestedCompareField(teams: Team[]): string {
  const available = getAvailableTeamCompareFields(teams);
  for (const key of available) {
    const norm = normalizeKey(key);
    if (SUGGESTED_HEADER_PATTERNS.some((p) => norm.includes(p))) {
      return key;
    }
  }
  return available[0] ?? "";
}

/**
 * Reads a team's value for the configured comparison field (falls back to auto-detected college/org column).
 */
export function getTeamCompareValue(team: Team, fieldKey?: string): string {
  const cleanField = (fieldKey ?? "").trim();
  const extras = team.extra_details ?? {};

  if (cleanField) {
    const normTarget = cleanField.toLowerCase();
    if (normTarget === "team_name" || normTarget === "team name") {
      return team.team_name ?? "";
    }
    if (normTarget === "project_title" || normTarget === "project") {
      return team.project_title ?? "";
    }
    if (normTarget === "members") return team.members ?? "";
    if (normTarget === "email") return team.email ?? "";

    if (extras[cleanField] !== undefined) {
      return String(extras[cleanField] ?? "").trim();
    }
    for (const [k, v] of Object.entries(extras)) {
      if (k.trim().toLowerCase() === normTarget) {
        return String(v ?? "").trim();
      }
    }
    return "";
  }

  // Fallback auto-detection when no explicit compare field has been saved yet
  for (const [k, v] of Object.entries(extras)) {
    const norm = normalizeKey(k);
    if (SUGGESTED_HEADER_PATTERNS.some((p) => norm.includes(p))) {
      return String(v ?? "").trim();
    }
  }
  return "";
}

/**
 * Checks whether a team's org/college matches an evaluator's org/college (conflict of interest).
 */
export function organizationsMatch(teamValue: string, evaluatorOrg: string): boolean {
  const tRaw = (teamValue ?? "").trim();
  const eRaw = (evaluatorOrg ?? "").trim();
  if (!tRaw || !eRaw) return false;

  const tAliases = extractOrgAliases(tRaw);
  const eAliases = extractOrgAliases(eRaw);

  for (const tAlias of tAliases) {
    const normT = normalizeText(tAlias);
    if (!normT) continue;
    const tTokens = normT
      .split(" ")
      .filter((tok) => tok.length >= 3 && !GENERIC_ORG_WORDS.has(tok));
    const tInitials = extractInitialisms(tAlias);

    for (const eAlias of eAliases) {
      const normE = normalizeText(eAlias);
      if (!normE) continue;

      if (normT === normE) return true;

      // Substring match only for longer distinctive strings (prevents matching generic words)
      if (
        normT.length >= 6 &&
        normE.length >= 6 &&
        (normT.includes(normE) || normE.includes(normT))
      ) {
        if (
          !GENERIC_ORG_WORDS.has(normT) &&
          !GENERIC_ORG_WORDS.has(normE)
        ) {
          return true;
        }
      }

      const eTokens = normE
        .split(" ")
        .filter((tok) => tok.length >= 3 && !GENERIC_ORG_WORDS.has(tok));
      if (tTokens.some((tok) => eTokens.includes(tok))) {
        return true;
      }

      // Acronym match (e.g. "PESCE" <-> "PES College of Engineering", "RVCE" <-> "RV College of Engineering")
      const eInitials = extractInitialisms(eAlias);
      const compactT = normT.replace(/\s+/g, "");
      const compactE = normE.replace(/\s+/g, "");

      if (
        !normE.includes(" ") &&
        compactE.length >= 4 &&
        tInitials.includes(compactE)
      ) {
        return true;
      }
      if (
        !normT.includes(" ") &&
        compactT.length >= 4 &&
        eInitials.includes(compactT)
      ) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Checks if assigning a specific evaluator to a specific team causes an org/college conflict.
 */
export function hasTeamEvaluatorConflict(
  team: Team,
  evaluator: EvaluatorProfile | undefined,
  conflictFieldKey?: string
): { conflict: boolean; teamOrg: string; evaluatorOrg: string } {
  const teamOrg = getTeamCompareValue(team, conflictFieldKey);
  const evaluatorOrg = (evaluator?.organization ?? "").trim();
  return {
    conflict: organizationsMatch(teamOrg, evaluatorOrg),
    teamOrg,
    evaluatorOrg,
  };
}

/**
 * Checks if a team matches any comma-separated track/category keywords configured for an evaluator.
 */
export function teamMatchesKeywords(
  team: Team,
  keywordsRaw: string,
  preferredFieldKey?: string
): boolean {
  const keywords = keywordsRaw
    .split(/[,;/|]+/)
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);

  if (keywords.length === 0) return false;

  const haystackParts = [
    getTeamCompareValue(team, preferredFieldKey),
    team.project_title ?? "",
    ...Object.values(team.extra_details ?? {}).map((v) => String(v ?? "")),
  ];
  const haystack = haystackParts.join(" ").toLowerCase();

  return keywords.some((kw) => haystack.includes(kw));
}
