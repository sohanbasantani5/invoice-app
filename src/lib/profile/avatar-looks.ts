/**
 * What each preset avatar looks like, in the same order as the picker (Settings > Profile > Logo & signature).
 * `colors` are the words a person might use, most natural first. tests/unit keeps this order in step with the picker.
 */
export const AVATAR_LOOKS = [
  { id: "sky-happy", look: "blue, happy", colors: ["blue", "sky", "sky blue", "light blue"] },
  { id: "mint-wink", look: "mint green, winking", colors: ["green", "mint", "light green"] },
  { id: "peach-blush", look: "peach, blushing", colors: ["peach", "orange", "coral"] },
  { id: "lavender-sleepy", look: "lavender purple, sleepy", colors: ["lavender", "purple", "violet"] },
  { id: "emerald-cool", look: "emerald dark green, sunglasses", colors: ["emerald", "dark green", "teal", "green", "sunglasses"] },
  { id: "rose-starry", look: "pink, star sparkles", colors: ["pink", "rose", "sparkles", "stars"] },
  { id: "amber-grin", look: "yellow amber, big grin", colors: ["yellow", "amber", "gold", "orange"] },
  { id: "indigo-calm", look: "indigo deep blue-purple, calm", colors: ["indigo", "dark blue", "navy", "blue", "purple"] },
  { id: "lilac-cat", look: "lilac purple, cat ears", colors: ["lilac", "purple", "cat"] },
  { id: "cyan-curious", look: "cyan aqua, curious", colors: ["cyan", "aqua", "turquoise", "light blue", "blue"] },
  { id: "slate-smirk", look: "grey slate, smirk", colors: ["grey", "gray", "slate", "silver"] },
  { id: "lime-joy", look: "lime green, joyful", colors: ["lime", "light green", "green"] },
] as const;

/** "Avatar 6 — pink, star sparkles" for the button with that 0-based position. */
export function avatarName(index: number): string {
  return `Avatar ${index + 1} — ${AVATAR_LOOKS[index]?.look ?? ""}`.trim();
}

const TINTS = [
  { dot: "#379CF0", soft: "#E6F4FF" },
  { dot: "#2FC488", soft: "#E3F8EE" },
  { dot: "#FF8872", soft: "#FFEEE8" },
  { dot: "#9F85EE", soft: "#F0EBFF" },
  { dot: "#FF86B0", soft: "#FFE8F1" },
  { dot: "#FFA21F", soft: "#FFF3DC" },
  { dot: "#12BFDD", soft: "#DDF8FD" },
  { dot: "#93DB22", soft: "#F1FBD9" },
] as const;

/** A steady colour for a client (the same client always gets the same one). */
export function clientTint(id: string): { dot: string; soft: string } {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619) >>> 0;
  return TINTS[h % TINTS.length];
}
