/**
 * The "intent brain" contract shared by the browser and /api/voice/intent: which phrases skip the model,
 * what context is sent, and a strict validator for whatever the model returns. Pure, no I/O.
 */
import { normalize, type ClientField, type VoiceAction } from "./command-parser";
import { isLabelOnlyValue } from "./fields";
import { MAX_ITEMS, type ScanItem, type ScanKind } from "./screen-scanner";

/** Actions on a specific on-screen element from the latest scan. */
export type DomAction =
  | { type: "click"; targetId: string; waitForNext?: boolean; statusText?: string }
  | { type: "fill"; targetId: string; value: string; statusText?: string }
  | { type: "toggle"; targetId: string; state: "on" | "off" | "flip"; statusText?: string }
  | { type: "select"; targetId: string; optionText: string; statusText?: string };
export type AgentAction = VoiceAction | DomAction;
export const isDomAction = (a: AgentAction): a is DomAction => ["click", "fill", "toggle", "select"].includes(a.type);

export type IntentItem = { index: number; name: string; qty: string; rate: string };
export type IntentRequest = { transcript: string; route: string; savedClients: string[]; items: IntentItem[]; elements: ScanItem[] };

const FAST = new Set([
  "dashboard", "dashboards", "डैशबोर्ड", "setting", "settings", "सेटिंग्स", "client", "clients", "क्लाइंट",
  "item", "items", "आइटम्स", "invoice", "invoices", "the invoice", "an invoice", "इनवॉइस", "calendar", "कैलेंडर",
  "save", "सेव", "undo", "redo", "scroll down", "scroll up", "scroll top", "scroll bottom",
]);

/** An exact one or two word navigation / toolbar command: handled locally, no network round trip. */
export function isFastPath(transcript: string): boolean {
  const plain = transcript.trim().toLowerCase().replace(/[.!?।]+$/, "");
  return FAST.has(plain) || FAST.has(normalize(transcript));
}
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : typeof v === "number" ? String(v) : "");

const KINDS = new Set<ScanKind>(["input", "textarea", "select", "toggle_switch", "section_panel", "template", "checkbox", "button", "link", "tab", "combobox", "option", "day"]);

function parseElement(raw: unknown): ScanItem | null {
  const e = (raw ?? {}) as Record<string, unknown>;
  const id = str(e.id, 8);
  const kind = e.kind as ScanKind;
  if (!/^e\d{1,3}$/.test(id) || !KINDS.has(kind)) return null;
  return {
    id,
    kind,
    label: str(e.label, 60),
    ...(typeof e.value === "string" ? { value: e.value.slice(0, 40) } : {}),
    ...(typeof e.checked === "boolean" ? { checked: e.checked } : {}),
    ...(typeof e.expanded === "boolean" ? { expanded: e.expanded } : {}),
    ...(Array.isArray(e.options) ? { options: e.options.slice(0, 45).map((o) => str(o, 40)) } : {}),
  };
}

/** Trim and bound an incoming request body. Null when there is no transcript. */
export function parseIntentRequest(body: unknown): IntentRequest | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const transcript = str(b.transcript, 500).trim();
  if (!transcript) return null;
  return {
    transcript,
    route: str(b.route, 100),
    elements: (Array.isArray(b.elements) ? b.elements : []).slice(0, MAX_ITEMS).map(parseElement).filter((e): e is ScanItem => e !== null),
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
const DELETE_OR_EDIT = /\b(delete|remove|hatao|change|update|cut|clear)\b|डिलीट|हटा/i;
const ASKS_ADD = /\b(add|insert|jod\w*|likh\w*|dalo|daalo)\b|जोड़|ऐड|एड|लिख|डालो/i;
const ASKS_TOGGLE = /\b(turn|switch) (it )?(on|off)\b|\b(toggle|enable|disable)\b/i;
/** Buttons that lose data, leave the account or send something need their verb to have been said. */
const RISKY: [RegExp, RegExp][] = [
  [/delete|remove|discard|disconnect/i, /delete|remove|discard|disconnect|hatao|डिलीट|हटा/i],
  [/sign ?out|log ?out/i, /sign ?out|log ?out|साइन आउट|लॉग ?आउट/i],
  [/cancel invoice|mark (as )?cancel/i, /cancel/i],
  [/\bsend\b|^email$|remind/i, /send|email|mail|remind|bhej|भेज/i],
];

/** Spoken filler the model sometimes leaves at the start of a value. */
export const cleanValue = (v: string) =>
  v.replace(/^\s*(?:write |type )?(?:the )?(?:name of )?(?:the |a )?(?:girl|boy)\s+/i, "").replace(/^\s*(?:write|type)\s+/i, "").trim();

const DATE_TALK = /\b(due date|issue date|duration|days?|on receipt|reference date|din|payment terms)\b/i;
const CLIENT_TALK = /\b(client|customer|bill to|clear client|remove client)\b/i;
const CLIENT_LABEL = /client|company name|bill to|customer|buyer/i;
const THEME_TALK = /\b(dark|light|theme|night)\b|\bmode\b|डार्क|लाइट|थीम/i;

/** A command about dates must not clear or edit the client unless the client was named. */
export function blocksClient(transcript: string, label: string): boolean {
  return DATE_TALK.test(transcript) && !CLIENT_TALK.test(transcript) && CLIENT_LABEL.test(label);
}

function sanitizeDom(a: Record<string, unknown>, request: IntentRequest): DomAction | null {
  const el = request.elements.find((e) => e.id === a.targetId);
  if (!el) return null; // unknown or stale id
  if (blocksClient(request.transcript, el.label)) return null;
  const targetId = el.id;
  const statusText = str(a.statusText, 60) || undefined;
  switch (a.type) {
    case "click":
      // The Save button is only pressed when the person said save.
      if (/^save\b/i.test(el.label.trim()) && !/\bsave\b|सेव/i.test(request.transcript)) return null;
      if (RISKY.some(([label, said]) => label.test(el.label) && !said.test(request.transcript))) return null;
      return { type: "click", targetId, waitForNext: a.waitForNext === true, statusText };
    case "fill": {
      if (!["input", "textarea", "combobox"].includes(el.kind) || typeof a.value !== "string") return null;
      if (ASKS_TOGGLE.test(request.transcript)) return null;
      // "type", "client type"… name a field; they must never end up typed into the client's name.
      if (CLIENT_LABEL.test(el.label) && isLabelOnlyValue(a.value)) return null;
      return { type: "fill", targetId, value: cleanValue(a.value).slice(0, 500), statusText };
    }
    case "toggle":
      if (el.kind !== "toggle_switch" && el.kind !== "checkbox") return null;
      return { type: "toggle", targetId, state: a.state === "on" || a.state === "off" ? a.state : "flip", statusText };
    default: {
      const optionText = str(a.optionText, 80).trim();
      return (el.kind === "select" || el.kind === "combobox") && optionText ? { type: "select", targetId, optionText, statusText } : null;
    }
  }
}

const num = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v.trim()) ? Number(v) : NaN);

function sanitizeOne(raw: unknown, request: IntentRequest): AgentAction | null {
  const lines = request.items.length;
  const a = (raw ?? {}) as Record<string, unknown>;
  const rowIndex = num(a.index);
  const validRow = Number.isInteger(rowIndex) && rowIndex >= 0 && rowIndex < lines;
  switch (a.type) {
    case "click":
    case "fill":
    case "toggle":
    case "select":
      return sanitizeDom(a, request);
    case "navigate": {
      let path = str(a.to, 60) || str(a.path, 60);
      if (path === "/settings" && a.settingsTab) path = `/settings?tab=${str(a.settingsTab, 20)}`;
      return PATHS.has(path) ? { type: "navigate", path } : null;
    }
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
      if (DATE_TALK.test(request.transcript) && !CLIENT_TALK.test(request.transcript)) return null;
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
{
      const to = str(a.direction, 8) || str(a.to, 8);
      return ["up", "down", "top", "bottom"].includes(to) ? { type: "scroll", to: to as "up" } : null;
    }
    case "theme":
      if (!THEME_TALK.test(request.transcript)) return null;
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

/** Keep only well-formed actions on elements that exist. Nothing but an explicit "add" creates a line item. */
export function sanitizeActions(output: unknown, request: IntentRequest): AgentAction[] {
  const list = (output as { actions?: unknown } | null)?.actions;
  if (!Array.isArray(list)) return [];
  const noAdd = DELETE_OR_EDIT.test(request.transcript) || !ASKS_ADD.test(request.transcript);
  const actions = list
    .slice(0, 6)
    .map((a) => sanitizeOne(a, request))
    .filter((a): a is AgentAction => a !== null && !(noAdd && a.type === "add_items"));
  return dropUnnamedFills(actions, request);
}

/** When one command fills several fields and only some were named, the others are misheard noise. */
function dropUnnamedFills(actions: AgentAction[], request: IntentRequest): AgentAction[] {
  const said = request.transcript.toLowerCase();
  const named = (a: AgentAction) => {
    if (a.type !== "fill") return true;
    const label = request.elements.find((e) => e.id === a.targetId)?.label.toLowerCase() ?? "";
    return label.split(/[^a-z]+/).some((w) => w.length > 2 && w !== "name" && said.includes(w));
  };
  const fills = actions.filter((a) => a.type === "fill");
  return fills.length > 1 && fills.some(named) ? actions.filter(named) : actions;
}

/** The rest of a chained command, to run after navigating. */
export function chainedRest(output: unknown): string | undefined {
  return str((output as { then?: unknown } | null)?.then, 300).trim() || undefined;
}