import { STATES } from "@/lib/india/states";

/** Common spellings and former names that should resolve to an app State value. */
const EXTRA_STATE_NAMES: Record<string, string[]> = {
  "01": ["Jammu and Kashmir", "J&K", "J and K"],
  "03": ["Panjab"],
  "05": ["Uttaranchal"],
  "07": ["NCT of Delhi", "National Capital Territory of Delhi"],
  "21": ["Orissa"],
  "24": ["Gujrat"],
  "26": ["Dadra and Nagar Haveli", "Daman and Diu", "Dadra & Nagar Haveli", "Daman & Diu"],
  "27": ["Maharastra"],
  "29": ["Karnatka"],
  "33": ["Tamilnadu"],
  "34": ["Pondicherry"],
  "35": ["Andaman and Nicobar Islands", "Andaman & Nicobar", "Andaman and Nicobar"],
  "36": ["Telengana"],
};

const STATE_KEY_ALIASES: Record<string, string> = {
  gujrat: "gujarat",
  karnatka: "karnataka",
  maharastra: "maharashtra",
  orissa: "odisha",
  pondicherry: "puducherry",
  telengana: "telangana",
  uttaranchal: "uttarakhand",
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A case-insensitive regex source for a state name, treating "and" and "&" alike. */
export function stateNamePattern(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((word) => {
      if (word === "&" || word.toLowerCase() === "and") return "(?:&|and)";
      return escapeRegExp(word);
    })
    .join("\\s+");
}

/** Official state name plus any accepted aliases, longest first. */
export function stateSearchNames(code: string): string[] {
  const official = STATES.find((state) => state.code === code)?.name;
  const names = [official, ...(EXTRA_STATE_NAMES[code] ?? [])].filter((name): name is string => Boolean(name));
  return [...new Set(names)].sort((a, b) => b.length - a.length);
}

/** Normalizes state labels for duplicate checks (Maharashtra / Maharastra / Maharashtra (27)). */
export function normalizeStateKey(value: string): string {
  const key = value
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-z]/g, "");
  return STATE_KEY_ALIASES[key] ?? key;
}

export function isSameStateName(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a?.trim() || !b?.trim()) return false;
  return normalizeStateKey(a) === normalizeStateKey(b);
}
