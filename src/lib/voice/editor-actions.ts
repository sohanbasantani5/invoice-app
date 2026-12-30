/** Pure helpers the invoice editor uses to apply voice actions to its form values. */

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

/** Existing client matching a spoken name: exact first, then one name containing the other. */
export function matchClient<C extends { name: string }>(clients: C[], spoken: string): C | null {
  const q = spoken.trim().toLowerCase();
  if (!q) return null;
  const exact = clients.find((c) => c.name.trim().toLowerCase() === q);
  if (exact) return exact;
  return clients.find((c) => {
    const n = c.name.trim().toLowerCase();
    return n.includes(q) || (n.length > 2 && q.includes(n));
  }) ?? null;
}

/** Number as the editor's decimal-string input value. */
export function toInputNumber(n: number): string {
  return String(Math.round(n * 100) / 100);
}
