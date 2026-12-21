import type { Diagnostic } from "../types.js";
import { excerpt } from "../security/redact.js";

export type ContentEntry = { path: string; content: string };

/**
 * Mutually exclusive tool choices. If two sources endorse different members of
 * the same group, that is surfaced as a *possible* conflict (heuristic, not a
 * semantic proof).
 */
const EXCLUSIVE_GROUPS: Array<{ name: string; members: string[] }> = [
  { name: "package manager", members: ["npm", "pnpm", "yarn", "bun"] },
  { name: "indentation", members: ["tabs", "spaces"] },
];

const ENDORSE_RE = /\b(?:use|using|prefer|run|install with|choose)\s+([a-z][\w.+-]{1,20})/gi;
const POSITIVE_RE = /\b(?:use|prefer|always use|always run)\s+([a-z][\w.+-]{1,30})/gi;
const NEGATIVE_RE = /\b(?:do not use|don't use|never use|avoid using|avoid|do not run|never run)\s+([a-z][\w.+-]{1,30})/gi;

function normalizedToken(value: string): string {
  return value.toLowerCase().replace(/[.,;:!?]+$/g, "");
}

function isNegatedAt(content: string, index: number): boolean {
  const prefix = content.slice(Math.max(0, index - 24), index);
  return /(?:do not|don't|never|avoid(?: using)?)\s*$/i.test(prefix);
}

type Finding = { path: string; line: number; evidence: string };

/** Regex matches arrive in offset order. Walk the lines once per scan. */
function locateMatches({ path, content }: ContentEntry) {
  let start = 0;
  let line = 1;
  let end = content.indexOf("\n");
  return (match: RegExpExecArray): Finding => {
    while (end !== -1 && end < match.index) {
      start = end + 1;
      line++;
      end = content.indexOf("\n", start);
    }
    // A directive can wrap after the verb. Include the line with its object.
    const last = match.index + match[0].length;
    const stop = end < last && end !== -1 ? content.indexOf("\n", last) : end;
    return { path, line, evidence: excerpt(content.slice(start, stop === -1 ? undefined : stop)) };
  };
}

/** Detect endorsements of conflicting members within an exclusive group. */
function detectGroupConflicts(entries: ContentEntry[]): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const group of EXCLUSIVE_GROUPS) {
    const endorsedBy = new Map<string, Finding>();
    for (const entry of entries) {
      ENDORSE_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      const locate = locateMatches(entry);
      while ((m = ENDORSE_RE.exec(entry.content)) !== null) {
        if (isNegatedAt(entry.content, m.index)) continue;
        const tok = normalizedToken(m[1] ?? "");
        if (group.members.includes(tok) && !endorsedBy.has(tok)) {
          endorsedBy.set(tok, locate(m));
        }
      }
    }
    if (endorsedBy.size > 1) {
      const parts = [...endorsedBy.entries()];
      out.push({
        code: "possible-conflict",
        level: "warning",
        message: `Possible ${group.name} conflict: ${parts
          .map(([tok, info]) => `${info.path}:${info.line} endorses ${tok}`)
          .join("; ")}`,
        paths: parts.map(([, info]) => info.path),
        lines: parts.map(([, info]) => info.line),
        evidence: parts.map(([, info]) => info.evidence),
      });
    }
  }
  return out;
}

/** Detect a token that one source says to use and another says to avoid. */
function detectNegationConflicts(entries: ContentEntry[]): Diagnostic[] {
  const positive = new Map<string, Finding>();
  const negative = new Map<string, Finding>();

  const collect = (
    re: RegExp,
    map: Map<string, Finding>,
    entry: ContentEntry,
    skipNegated: boolean,
  ): void => {
    const locate = locateMatches(entry);
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(entry.content)) !== null) {
      if (skipNegated && isNegatedAt(entry.content, m.index)) continue;
      const tok = normalizedToken(m[1] ?? "");
      if (tok.length < 2) continue;
      if (!map.has(tok)) {
        map.set(tok, locate(m));
      }
    }
  };

  for (const entry of entries) {
    collect(POSITIVE_RE, positive, entry, true);
    collect(NEGATIVE_RE, negative, entry, false);
  }

  const out: Diagnostic[] = [];
  for (const [tok, pos] of positive) {
    const neg = negative.get(tok);
    if (neg && neg.path !== pos.path) {
      out.push({
        code: "possible-conflict",
        level: "warning",
        message: `Possible conflict on "${tok}": ${pos.path}:${pos.line} says to use it while ${neg.path}:${neg.line} says to avoid it`,
        paths: [pos.path, neg.path],
        lines: [pos.line, neg.line],
        evidence: [pos.evidence, neg.evidence],
      });
    }
  }
  return out;
}

/**
 * Run heuristic conflict detection across loadable source contents. All results
 * are labelled possible conflicts: without an LLM we cannot claim complete
 * semantic understanding of natural-language instructions.
 */
export function detectConflicts(entries: ContentEntry[]): Diagnostic[] {
  if (entries.length < 2) return [];
  return [...detectGroupConflicts(entries), ...detectNegationConflicts(entries)];
}
