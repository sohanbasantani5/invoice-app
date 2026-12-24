import { STATES, stateName as stateNameForCode } from "@/lib/india/states";
import { isSameStateName, stateNamePattern, stateSearchNames } from "./state-aliases";

export type ParsedIndianAddress = {
  /** Street portion after removing the trailing city, state, country and PIN code. */
  address: string;
  city: string | null;
  pincode: string | null;
  stateCode: string | null;
  stateName: string | null;
};

type PinMatch = { value: string; index: number };
type StateMatch = { code: string; name: string; index: number; matchedLength: number; precededBy: string };

// India Post's two-digit PIN regions. Three-digit exceptions below take priority.
const PIN_PREFIX_STATE: Record<string, string> = {
  "11": "07",
  "12": "06",
  "13": "06",
  "14": "03",
  "15": "03",
  "16": "04",
  "17": "02",
  "18": "01",
  "19": "01",
  "20": "09",
  "21": "09",
  "22": "09",
  "23": "09",
  "24": "09",
  "25": "09",
  "26": "09",
  "27": "09",
  "28": "09",
  "30": "08",
  "31": "08",
  "32": "08",
  "33": "08",
  "34": "08",
  "36": "24",
  "37": "24",
  "38": "24",
  "39": "24",
  "40": "27",
  "41": "27",
  "42": "27",
  "43": "27",
  "44": "27",
  "45": "23",
  "46": "23",
  "47": "23",
  "48": "23",
  "49": "22",
  "50": "36",
  "51": "37",
  "52": "37",
  "53": "37",
  "56": "29",
  "57": "29",
  "58": "29",
  "59": "29",
  "60": "33",
  "61": "33",
  "62": "33",
  "63": "33",
  "64": "33",
  "67": "32",
  "68": "32",
  "69": "32",
  "70": "19",
  "71": "19",
  "72": "19",
  "73": "19",
  "74": "19",
  "75": "21",
  "76": "21",
  "77": "21",
  "78": "18",
  "79": "18",
  "80": "10",
  "81": "10",
  "82": "20",
  "83": "20",
  "84": "10",
  "85": "10",
};

const PIN_EXACT_STATE: Record<string, string> = {
  "194": "38", // Ladakh
  "246": "05", // Uttarakhand
  "247": "05",
  "248": "05",
  "249": "05",
  "263": "05",
  "403": "30", // Goa
  "605": "34", // Puducherry
  "609": "34",
  "737": "11", // Sikkim
  "744": "35", // Andaman & Nicobar Islands
  "790": "12", // Arunachal Pradesh
  "791": "12",
  "792": "12",
  "793": "17", // Meghalaya
  "794": "17",
  "795": "14", // Manipur
  "796": "15", // Mizoram
  "797": "13", // Nagaland
  "798": "13",
  "799": "16", // Tripura
};

const STREET_WORDS = new Set([
  "apartment",
  "apt",
  "bldg",
  "building",
  "chs",
  "circle",
  "colony",
  "complex",
  "extension",
  "extn",
  "flat",
  "floor",
  "gali",
  "house",
  "lane",
  "limited",
  "ltd",
  "marg",
  "market",
  "nagar",
  "office",
  "opp",
  "opposite",
  "path",
  "phase",
  "plot",
  "road",
  "rd",
  "sector",
  "shop",
  "st",
  "street",
  "survey",
  "wing",
]);

function normalizeInput(input: string): string {
  return input
    .replace(/\r\n?/g, "\n")
    .replace(/\s*\n\s*/g, ", ")
    .replace(/[\t ]+/g, " ")
    .replace(/,\s*,+/g, ", ")
    .trim();
}

function trimMarkerEnd(value: string): string {
  return value.replace(/^[\s,;–—-]+|[\s,;–—-]+$/g, "").trim();
}

function tidyStreet(value: string): string {
  return trimMarkerEnd(value)
    .replace(/\s*,\s*,+/g, ", ")
    .replace(/[\t ]+/g, " ")
    .trim();
}

function stripTrailingCountry(value: string): string {
  return trimMarkerEnd(value.replace(/(?:^|[\s,;–—-])india\.?$/i, ""));
}

function findPin(value: string): PinMatch | null {
  const re = /(?:^|[^\d])([1-9]\d{5})(?!\d)/g;
  let match: RegExpExecArray | null;
  let found: PinMatch | null = null;
  while ((match = re.exec(value))) {
    const index = match.index + match[0].indexOf(match[1]);
    found = { value: match[1], index };
  }
  return found;
}

function removePin(value: string, pin: PinMatch): string {
  return `${value.slice(0, pin.index)} ${value.slice(pin.index + pin.value.length)}`
    .replace(/[\t ]+/g, " ")
    .trim();
}

function findStateAtEnd(value: string): StateMatch | null {
  const text = trimMarkerEnd(value);
  let best: StateMatch | null = null;

  for (const state of STATES) {
    for (const name of stateSearchNames(state.code)) {
      const re = new RegExp(`(^|[^A-Za-z])(${stateNamePattern(name)})\\s*\\.?$`, "i");
      const match = re.exec(text);
      if (!match) continue;
      const index = match.index + match[1].length;
      const matchedLength = match[2].length;

      // "New Delhi" is a city, not the State value "Delhi". PIN 110001 still maps to Delhi.
      if (state.code === "07" && /new\s*$/i.test(text.slice(0, index))) continue;

      if (
        !best ||
        matchedLength > best.matchedLength ||
        (matchedLength === best.matchedLength && index < best.index)
      ) {
        best = { code: state.code, name: state.name, index, matchedLength, precededBy: text[index - 1] ?? "" };
      }
    }
  }

  return best;
}

function stateCodeForPin(pincode: string): string | null {
  return PIN_EXACT_STATE[pincode.slice(0, 3)] ?? PIN_PREFIX_STATE[pincode.slice(0, 2)] ?? null;
}

function looksLikeStreet(value: string): boolean {
  return value
    .toLowerCase()
    .split(/\s+/)
    .some((word) => STREET_WORDS.has(word.replace(/[^a-z]/g, "")));
}

function cleanCityCandidate(value: string, stateName: string | null): string | null {
  const city = value
    .replace(/^[\s,;–—-]+|[\s,;–—-]+$/g, "")
    .replace(/^city\s*[:\-]\s*/i, "")
    .replace(/[\t ]+/g, " ")
    .trim();

  if (!city || city.length > 80) return null;
  if (!/[A-Za-z]/.test(city) || /\d/.test(city)) return null;
  if (looksLikeStreet(city)) return null;
  if (isSameStateName(city, stateName)) return null;
  return city;
}

/**
 * Extracts a city only when a delimiter makes the boundary clear. This deliberately
 * prefers leaving City untouched over turning a street fragment into a city.
 */
function extractCity(source: string, allowWholeSegment: boolean, stateName: string | null): string | null {
  const text = trimMarkerEnd(source);
  if (!text) return null;

  const lastComma = Math.max(text.lastIndexOf(","), text.lastIndexOf(";"));
  if (lastComma >= 0) return cleanCityCandidate(text.slice(lastComma + 1), stateName);
  if (!allowWholeSegment) return null;
  return cleanCityCandidate(text, stateName);
}

function removeCityAtEnd(value: string, city: string): string {
  const escaped = city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const re = new RegExp(`(^|[^A-Za-z0-9])${escaped}\\s*\.?$`, "i");
  const match = re.exec(trimMarkerEnd(value));
  if (!match) return value;
  return trimMarkerEnd(value.slice(0, match.index));
}

/**
 * Parses a pasted Indian address without any network call.
 *
 * Returns null when neither a valid 6-digit PIN nor a recognizable State is present,
 * so callers can leave City / PIN / State untouched. The caller should only overwrite
 * fields whose values are non-null.
 */
export function parseIndianAddress(input: string): ParsedIndianAddress | null {
  const normalized = normalizeInput(input);
  if (!normalized) return null;

  const withoutCountry = stripTrailingCountry(normalized);
  const pin = findPin(withoutCountry);
  const withoutPin = pin ? removePin(withoutCountry, pin) : withoutCountry;
  const stateMatch = findStateAtEnd(withoutPin);
  const withoutState = stateMatch ? trimMarkerEnd(withoutPin.slice(0, stateMatch.index)) : withoutPin;

  if (!pin && !stateMatch) return null;

  const pinStateCode = pin ? stateCodeForPin(pin.value) : null;
  const stateCode = stateMatch?.code ?? pinStateCode;
  const stateName = stateMatch?.name ?? (stateNameForCode(stateCode) || null);

  // Once a PIN/State is known, a delimiter-free remainder can be tried as a whole;
  // cleanCityCandidate rejects street names, digits and state duplicates.
  const allowWholeSegment = Boolean(pin || stateMatch);
  const city = extractCity(withoutState, allowWholeSegment, stateName);
  const street = city ? removeCityAtEnd(withoutState, city) : withoutState;

  return {
    address: tidyStreet(street),
    city,
    pincode: pin?.value ?? null,
    stateCode: stateCode || null,
    stateName: stateName || null,
  };
}
