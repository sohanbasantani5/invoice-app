/** Pure helpers the invoice editor uses to apply voice actions to its form values. */

import { STATES } from "@/lib/india/states";
import { isSameStateName, normalizeStateKey } from "@/lib/address/state-aliases";

export interface LineLike {
  name?: string;
  rate?: string;
}

export function isBlankLine(l: LineLike): boolean {
  return !(l.name ?? "").trim() && !(l.rate ?? "").trim();
}

/** Put each name on the first blank row, adding rows when none are left. */
export function applyAddItems<T extends LineLike>(lines: T[], names: string[], makeLine: () => T): { lines: T[]; lastIndex: number } {
  const next = lines.map((l) => ({ ...l }));
  let lastIndex = -1;
  for (const name of names) {
    let i = next.findIndex(isBlankLine);
    if (i < 0) {
      next.push(makeLine());
      i = next.length - 1;
    }
    next[i] = { ...next[i], name };
    lastIndex = i;
  }
  return { lines: next, lastIndex };
}

/** Line that rate / quantity commands change: the one being edited, else the last named line. */
export function pickTargetLine(lines: LineLike[], activeIndex: number): number {
  if (!lines.length) return -1;
  if (activeIndex >= 0 && activeIndex < lines.length) return activeIndex;
  for (let i = lines.length - 1; i >= 0; i--) if ((lines[i].name ?? "").trim()) return i;
  return lines.length - 1;
}

/** Levenshtein edit distance. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** 0..1 similarity of a spoken name to a saved client name: whole name, each word, and same-length prefixes. */
export function nameSimilarity(spoken: string, name: string): number {
  const q = squash(spoken);
  const n = squash(name);
  if (!q || !n) return 0;
  if (q === n) return 1;
  if (q.length >= 3 && (n.includes(q) || (n.length > 2 && q.includes(n)))) return 0.9;
  const sim = (a: string, b: string) => 1 - editDistance(a, b) / Math.max(a.length, b.length);
  let best = sim(q, n);
  const candidates = [n, ...name.toLowerCase().split(/[^\p{L}\p{N}]+/u).map(squash).filter(Boolean)];
  for (const c of candidates) {
    best = Math.max(best, sim(q, c));
    // Chrome mishears the tail ("frame" for "fame fusion"): compare with prefixes of nearly the spoken length.
    for (const len of [q.length - 1, q.length, q.length + 1]) {
      if (len >= 3 && len < c.length) best = Math.max(best, sim(q, c.slice(0, len)));
    }
  }
  return best;
}

/** Strong-match threshold for fuzzy client selection. */
export const CLIENT_MATCH_MIN = 0.75;

/**
 * Saved client for a spoken name: exact, then containment, then fuzzy (typos and mishearings).
 * A fuzzy match must be strong and clearly better than the runner-up, so a wrong client is never picked.
 */
export function matchClient<C extends { name: string }>(clients: C[], spoken: string): C | null {
  const q = spoken.trim().toLowerCase();
  if (!q) return null;
  const exact = clients.find((c) => c.name.trim().toLowerCase() === q);
  if (exact) return exact;
  const contained = clients.find((c) => {
    const n = c.name.trim().toLowerCase();
    return n.includes(q) || (n.length > 2 && q.includes(n));
  });
  if (contained) return contained;
  const scored = clients.map((c) => ({ c, s: nameSimilarity(q, c.name) })).sort((a, b) => b.s - a.s);
  const [top, next] = scored;
  if (!top || top.s < CLIENT_MATCH_MIN) return null;
  if (next && top.s - next.s < 0.1) return null;
  return top.c;
}
/** Number as the editor's decimal-string input value. */
export function toInputNumber(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/** GST state code for a spoken state name ("gujarat", "tamil nadu"); null when nothing matches. */
export function findStateCode(spoken: string): string | null {
  const q = normalizeStateKey(spoken);
  if (!q) return null;
  const exact = STATES.find((s) => isSameStateName(s.name, spoken));
  if (exact) return exact.code;
  const best = STATES.map((s) => ({ s, d: editDistance(q, normalizeStateKey(s.name)) }))
    .filter((x) => x.d <= Math.max(1, Math.floor(q.length / 6)))
    .sort((a, b) => a.d - b.d)[0];
  return best ? best.s.code : null;
}

/** Bill-to field each spoken client field writes to. */
export const BUYER_FIELD = {
  pan: "pan",
  gstin: "gstin",
  contact_person: "contact_person",
  address: "address_line1",
  city: "city",
  pincode: "pincode",
  email: "email",
  phone: "phone",
} as const;