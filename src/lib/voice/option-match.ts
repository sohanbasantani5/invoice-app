/** Fuzzy choice of a dropdown option from what was said, including common mishearings. */
import { nameSimilarity } from "./editor-actions";
import { ordinalOf } from "./ordinals";

const ALIASES: Record<string, string> = {
  "mother store": "maharashtra",
  maha: "maharashtra",
  "maha rashtra": "maharashtra",
  गुजरात: "gujarat",
  महाराष्ट्र: "maharashtra",
};
const CANCEL = /^(cancel|close|close it|never ?mind|leave it|stop|band karo|rehne do|रहने दो|बंद करो)$/i;
const POLITE = /\b(please|select|choose|option|the|karo|kar do|wala)\b/g;

export const isCancel = (spoken: string) => CANCEL.test(spoken.trim().replace(/[.!?।]+$/, ""));

/** Index of the best option, or -1 when nothing is a clear match. */
export function matchOption(spoken: string, options: string[]): number {
  let q = spoken.toLowerCase().replace(/[.!?।,]+/g, " ").replace(POLITE, " ").replace(/\s+/g, " ").trim();
  if (!q) return -1;
  const n = ordinalOf(q.replace(/\b(one|number)\b/g, " ").trim()) ?? (/^(number )?\d{1,2}$/.test(q) ? Number(q.replace("number ", "")) : null);
  if (n !== null) return n === -1 ? options.length - 1 : n <= options.length ? n - 1 : -1;
  q = ALIASES[q] ?? q;
  const scored = options.map((o, i) => ({ i, s: nameSimilarity(q, o), exact: o.trim().toLowerCase() === q }));
  const exact = scored.find((x) => x.exact);
  if (exact) return exact.i;
  const [top, next] = scored.sort((a, b) => b.s - a.s);
  if (!top || top.s < 0.7) return -1;
  return next && top.s - next.s < 0.05 ? -1 : top.i;
}
