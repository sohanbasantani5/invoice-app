/**
 * The "intent brain" contract shared by the browser and /api/voice/intent: which phrases skip the model,
 * what context is sent, and a strict validator for whatever the model returns. Pure, no I/O.
 */
import { normalize, type ClientField, type VoiceAction } from "./command-parser";

export type IntentItem = { index: number; name: string; qty: string; rate: string };
export type IntentRequest = { transcript: string; route: string; savedClients: string[]; items: IntentItem[] };

const FAST = new Set([
  "dashboard", "dashboards", "डैशबोर्ड", "setting", "settings", "सेटिंग्स", "client", "clients", "क्लाइंट",
  "item", "items", "आइटम्स", "invoice", "invoices", "इनवॉइस", "calendar", "कैलेंडर", "save", "सेव", "undo", "redo",
]);

/** A single exact navigation / toolbar word: handled locally, no network round trip. */
export function isFastPath(transcript: string): boolean {
  const s = normalize(transcript);
  return FAST.has(s) || FAST.has(transcript.trim().toLowerCase().replace(/[.!?।]+$/, ""));
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : typeof v === "number" ? String(v) : "");

/** Trim and bound an incoming request body. Null when there is no transcript. */
export function parseIntentRequest(body: unknown): IntentRequest | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const transcript = str(b.transcript, 500).trim();
  if (!transcript) return null;
  return {
    transcript,
    route: str(b.route, 100),
    savedClients: (Array.isArray(b.savedClients) ? b.savedClients : []).slice(0, 200).map((c) => str(c, 100)).filter(Boolean),
    items: (Array.isArray(b.items) ? b.items : []).slice(0, 50).map((raw, index) => {
      const i = (raw ?? {}) as Record<string, unknown>;
      return { index, name: str(i.name, 120), qty: str(i.qty, 20), rate: str(i.rate, 20) };
    }),
  };
}

const PATHS = new Set(["/dashboard", "/invoices", "/invoices/new", "/clients", "/items", "/calendar", "/settings",
  ...["profile", "payments", "defaults", "email", "account"].map((t) => `/settings?tab=${t}`)]);
const TEMPLATE_IDS = new Set(["default", "rose", "studio", "creative", "bakery", "pink_modern", "elegant", "lime", "dynamic", "proforma-corporate"]);
const FIELDS = new Set<ClientField>(["pan", "gstin", "contact_person", "address", "city", "state", "pincode", "email", "phone"]);
const DELETE_OR_EDIT = /\b(delete|remove|hatao|change|update)\b|डिलीट|हटा/i;

const num = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v.trim()) ? Number(v) : NaN);

function sanitizeOne(raw: unknown, lines: number): VoiceAction | null {
  const a = (raw ?? {}) as Record<string, unknown>;
  const rowIndex = num(a.index);
  const validRow = Number.isInteger(rowIndex) && rowIndex >= 0 && rowIndex < lines;
  switch (a.type) {
    case "navigate":
      return typeof a.path === "string" && PATHS.has(a.path) ? { type: "navigate", path: a.path } : null;
    case "set_rate": {
      const rate = num(a.rate);
      if (!(rate >= 0 && rate <= 1e10)) return null;
      // A row that was named but doesn't exist must not silently edit some other row.
      if (a.index != null && !validRow) return null;
      return validRow ? { type: "set_rate", rate, index: rowIndex } : { type: "set_rate", rate };
    }
    case "set_quantity": {
      const quantity = num(a.quantity);
      if (!(quantity > 0 && quantity <= 1e7)) return null;
      if (a.index != null && !validRow) return null;
      return validRow ? { type: "set_quantity", quantity, index: rowIndex } : { type: "set_quantity", quantity };
    }
    case "delete_item":
      return validRow || (rowIndex === -1 && lines > 0) ? { type: "delete_item", index: rowIndex } : null;
    case "select_calendar_date": {
      const day = num(a.day);
      return Number.isInteger(day) && day >= 1 && day <= 31 ? { type: "select_calendar_date", day } : null;
    }
    case "add_items": {
      const names = (Array.isArray(a.names) ? a.names : []).map((n) => str(n, 120).trim()).filter(Boolean).slice(0, 20);
      return names.length ? { type: "add_items", names } : null;
    }
    case "set_client": {
      const name = str(a.name, 100).trim();
      return name ? { type: "set_client", name } : null;
    }
    case "set_field": {
      const value = str(a.value, 200).trim();
      return FIELDS.has(a.field as ClientField) && value ? { type: "set_field", field: a.field as ClientField, value } : null;
    }
    case "set_template":
      return typeof a.id === "string" && TEMPLATE_IDS.has(a.id) ? { type: "set_template", id: a.id } : null;
    case "set_due": {
      const days = num(a.days);
      return [0, 7, 15, 30].includes(days) ? { type: "set_due", days } : null;
    }
    case "scroll":
      return ["up", "down", "top", "bottom"].includes(a.to as string) ? { type: "scroll", to: a.to as "up" } : null;
    case "theme":
      return ["dark", "light", "toggle"].includes(a.mode as string) ? { type: "theme", mode: a.mode as "dark" } : null;
    case "sidebar":
      return { type: "sidebar", collapsed: typeof a.collapsed === "boolean" ? a.collapsed : null };
    case "toggle_proforma":
      return { type: "toggle_proforma", value: typeof a.value === "boolean" ? a.value : null };
    case "save":
    case "download":
    case "undo":
    case "redo":
      return { type: a.type };
    default:
      return null;
  }
}

/** Keep only well-formed actions. Edit / delete phrases can never add a line item. */
export function sanitizeActions(output: unknown, request: IntentRequest): VoiceAction[] {
  const list = (output as { actions?: unknown } | null)?.actions;
  if (!Array.isArray(list)) return [];
  const noAdd = DELETE_OR_EDIT.test(request.transcript) && !/\badd\b/i.test(request.transcript);
  return list
    .slice(0, 6)
    .map((a) => sanitizeOne(a, request.items.length))
    .filter((a): a is VoiceAction => a !== null && !(noAdd && a.type === "add_items"));
}