/** Which preset avatar a spoken position or colour means. Pure. */
import { AVATAR_LOOKS } from "@/lib/profile/avatar-looks";
import { ordinalOf, plain } from "./ordinals";

export type AvatarMatch = { kind: "one"; index: number } | { kind: "many"; indexes: number[] } | { kind: "none" };

const FILLER = /\b(select|pick|choose|use|set|the|avatar|profile|picture|photo|one|number|please|wala|karo|kar do)\b/g;

export const ALL_AVATAR_WORDS = [...new Set(AVATAR_LOOKS.flatMap((a) => a.colors as readonly string[]))];

/** "6th", "sixth", "6", "pink", "dark green". */
export function matchAvatar(spoken: string): AvatarMatch {
  const q = plain(spoken).replace(FILLER, " ").replace(/\s+/g, " ").trim();
  if (!q) return { kind: "none" };
  const n = /^\d{1,2}(?:st|nd|rd|th)?$/.test(q) ? parseInt(q, 10) : ordinalOf(q);
  if (n !== null) {
    const i = n === -1 ? AVATAR_LOOKS.length - 1 : n - 1;
    return i >= 0 && i < AVATAR_LOOKS.length ? { kind: "one", index: i } : { kind: "none" };
  }
  // An avatar's own first colour word wins ("pink"), then any avatar that uses the word ("purple").
  const first = AVATAR_LOOKS.flatMap((a, i) => (a.colors[0] === q ? [i] : []));
  const any = AVATAR_LOOKS.flatMap((a, i) => ((a.colors as readonly string[]).includes(q) ? [i] : []));
  const found = first.length === 1 ? first : any;
  if (found.length === 1) return { kind: "one", index: found[0] };
  return found.length ? { kind: "many", indexes: found } : { kind: "none" };
}
