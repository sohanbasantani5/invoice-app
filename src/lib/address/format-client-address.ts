import { stateLabel, stateName } from "@/lib/india/states";
import { isSameStateName, stateNamePattern, stateSearchNames } from "./state-aliases";

export type ClientAddressParts = {
  address_line1?: string | null;
  address_line2?: string | null;
  city?: string | null;
  pincode?: string | null;
  state_code?: string | null;
  country?: string | null;
};

export type ClientAddressFormatOptions = {
  /** Include the GST-style state line. Default true. */
  includeState?: boolean;
  /** Include a non-Indian country line when there is no state. Default true. */
  includeCountry?: boolean;
  /** Override the generated state line, or pass null to omit it. */
  stateLine?: string | null;
};

function clean(value: string | null | undefined): string {
  return (value ?? "").replace(/[\t ]+/g, " ").trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
}

function containsText(haystack: string, needle: string): boolean {
  if (!needle) return false;
  if (/^\d+$/.test(needle)) {
    return new RegExp(`(^|[^\\d])${escapeRegExp(needle)}(?![\\d])`, "i").test(haystack);
  }
  return new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(needle)}(?=$|[^A-Za-z0-9])`, "i").test(haystack);
}

/** Removes a trailing State name from a City value such as "Navi Mumbai, Maharashtra". */
function stripStateFromCity(value: string, stateCode: string): { value: string; wasState: boolean } {
  let city = value.replace(/\s*\(\s*\d{2}\s*\)\s*$/, "").trim();
  if (!stateCode) return { value: city, wasState: false };

  for (const name of stateSearchNames(stateCode)) {
    const re = new RegExp(`(^|[\\s,;–—-])${stateNamePattern(name)}\\s*$`, "i");
    const match = re.exec(city);
    if (!match) continue;
    city = city
      .slice(0, match.index)
      .replace(/[\s,;–—-]+$/g, "")
      .trim();
    return { value: city, wasState: true };
  }

  return { value: city, wasState: false };
}

/** Removes a State name from an address line when the State is printed separately. */
function stripStateFromAddressLine(line: string, stateCode: string): string {
  if (!stateCode) return line;

  for (const name of stateSearchNames(stateCode)) {
    const pattern = stateNamePattern(name);

    if (new RegExp(`^\\s*${pattern}\\s*(?:\\(\\d{2}\\))?\\s*$`, "i").test(line)) return "";

    const trailing = new RegExp(`(^|[\\s,;–—-])${pattern}\\s*$`, "i").exec(line);
    if (trailing) {
      const prefix = line.slice(0, trailing.index);
      // "New Delhi" is a city, not a duplicated State line.
      if (!(stateCode === "07" && /new\s*$/i.test(prefix))) return prefix.replace(/[\s,;–—-]+$/g, "");
      continue;
    }

    const beforePin = new RegExp(`(^|[\\s,;–—-])${pattern}(?=\\s*[-–—]?\\s*\\d{6}\\s*$)`, "i").exec(line);
    if (beforePin) {
      const prefix = line
        .slice(0, beforePin.index)
        .trim()
        .replace(/[\s,;–—-]+$/g, "");
      if (stateCode === "07" && /new\s*$/i.test(prefix)) continue;
      const pin = line
        .slice(beforePin.index + beforePin[0].length)
        .trim()
        .replace(/^[-–—]\s*/, "");
      return `${prefix} ${pin}`.trim();
    }

    const leading = new RegExp(`^\\s*${pattern}\\s*[,;–—-]\\s*`, "i");
    if (leading.test(line)) return line.replace(leading, "");
  }

  return line;
}

/**
 * Builds deduplicated BILL TO address lines shared by the live preview and every PDF template.
 *
 * Address lines stay as entered. City / PIN are only added when absent from Address or
 * Address line 2, and a City that is actually the State (including common misspellings)
 * is suppressed so the GST State line is the only place it appears.
 */
export function formatClientAddressLines(
  parts: ClientAddressParts,
  options: ClientAddressFormatOptions = {},
): string[] {
  const includeState = options.includeState !== false;
  const includeCountry = options.includeCountry !== false;

  const addressLines: string[] = [];
  const seen = new Set<string>();
  const state = stateName(parts.state_code);
  for (const raw of [parts.address_line1, parts.address_line2]) {
    const line = clean(raw);
    if (!line) continue;
    const withoutState = state ? stripStateFromAddressLine(line, parts.state_code ?? "") : line;
    if (!withoutState) continue;
    const key = withoutState.toLowerCase().replace(/\s+/g, " ");
    if (seen.has(key)) continue;
    seen.add(key);
    addressLines.push(withoutState);
  }

  const addressText = addressLines.join("\n");
  const rawCity = clean(parts.city);
  const strippedCity = stripStateFromCity(rawCity, parts.state_code ?? "");
  const city = strippedCity.wasState && isSameStateName(strippedCity.value, state) ? "" : strippedCity.value;
  const pincode = clean(parts.pincode);

  const lines = [...addressLines];
  const cityPin: string[] = [];
  if (city && !containsText(addressText, city)) cityPin.push(city);
  if (pincode && !containsText(addressText, pincode)) cityPin.push(pincode);
  if (cityPin.length) lines.push(cityPin.join(" "));

  const stateLine =
    options.stateLine !== undefined
      ? options.stateLine
      : includeState && parts.state_code
        ? `State: ${stateLabel(parts.state_code)}`
        : null;
  if (stateLine?.trim()) {
    lines.push(stateLine.trim());
  } else if (includeCountry && !parts.state_code && parts.country && parts.country.trim() && parts.country.trim() !== "India") {
    lines.push(parts.country.trim());
  }

  return lines;
}
