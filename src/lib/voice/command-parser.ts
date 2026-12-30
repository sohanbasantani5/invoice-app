/**
 * Voice command parser. Pure and synchronous: text in, ordered actions out. No network, no DOM.
 * Understands English plus romanized and Devanagari Hinglish, and chained commands
 * ("save kar do aur download pe click kar do").
 */

export type VoiceAction =
  | { type: "navigate"; path: string }
  | { type: "add_items"; names: string[] }
  | { type: "set_rate"; rate: number; index?: number }
  | { type: "set_quantity"; quantity: number; index?: number }
  /** `index` is 0-based; -1 means the last line. */
  | { type: "delete_item"; index: number }
  | { type: "select_calendar_date"; day: number }
  | { type: "set_client"; name: string; /** Type this name as it is; do not look for a saved client. */ custom?: boolean }
  | { type: "save" }
  | { type: "download" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "toggle_proforma"; value: boolean | null }
  | { type: "set_template"; id: string }
  | { type: "set_field"; field: ClientField; value: string }
  | { type: "set_due"; days: number }
  | { type: "scroll"; to: "up" | "down" | "top" | "bottom" }
  | { type: "theme"; mode: "dark" | "light" | "toggle" }
  | { type: "sidebar"; collapsed: boolean | null }
  | { type: "unknown"; raw: string };

/** Client / bill-to fields a spoken command can set. */
export type ClientField = "pan" | "gstin" | "contact_person" | "address" | "city" | "state" | "pincode" | "email" | "phone";

/** Actions handled by the app shell (navigation, scrolling, theme, sidebar) rather than the invoice editor. */
export type ShellVoiceAction = Extract<VoiceAction, { type: "navigate" | "scroll" | "theme" | "sidebar" | "unknown" }>;

/** Actions the invoice editor handles. */
export type EditorVoiceAction = Exclude<VoiceAction, ShellVoiceAction>;

// ─── normalisation ───────────────────────────────────────────────────────────

/** Devanagari words mapped to the romanized keyword the rules below know. */
const DEVANAGARI: Record<string, string> = {
  डैशबोर्ड: "dashboard",
  डैशबोर्ड्: "dashboard",
  होम: "home",
  इनवॉइस: "invoices",
  इन्वॉइस: "invoices",
  इनवोइस: "invoices",
  इनवॉइसेस: "invoices",
  बिल: "bill",
  बिल्स: "bills",
  क्लाइंट: "client",
  क्लाइंट्स: "clients",
  ग्राहक: "client",
  कस्टमर: "customer",
  सेटिंग्स: "settings",
  सेटिंग: "settings",
  सेव: "save",
  डाउनलोड: "download",
  पीडीएफ: "pdf",
  अनडू: "undo",
  रीडू: "redo",
  प्रोफार्मा: "proforma",
  प्रोफॉर्मा: "proforma",
  ऑन: "on",
  ऑफ: "off",
  रेट: "rate",
  अमाउंट: "amount",
  प्राइस: "price",
  क्वांटिटी: "quantity",
  आइटम: "item",
  आइटम्स: "items",
  जोड़ो: "add",
  जोड़: "add",
  नया: "naya",
  नई: "nayi",
  न्यू: "new",
  में: "mein",
  मैं: "mein",
  मे: "mein",
  जाओ: "jao",
  खोलो: "kholo",
  लिखो: "likho",
  लिख: "likh",
  दो: "do",
  करो: "karo",
  कर: "kar",
  पर: "pe",
  क्लिक: "click",
  और: "aur",
  फिर: "phir",
  हजार: "hazaar",
  हज़ार: "hazaar",
  लाख: "lakh",
  करोड़: "crore",
  सौ: "sau",
  एक: "ek",
  तीन: "teen",
  चार: "char",
  पांच: "paanch",
  पाँच: "paanch",
  दस: "das",
  बीस: "bees",
  ओपन: "open",
  कैलेंडर: "calendar",
  कैलंडर: "calendar",
  पेमेंट्स: "payments",
  पेमेंट: "payment",
  प्रोफाइल: "profile",
  ईमेल: "email",
  अकाउंट: "account",
  डिफॉल्ट: "defaults",
  डिफॉल्ट्स: "defaults",
  सेक्शन: "section",
  टैब: "tab",
  नीचे: "neeche",
  ऊपर: "upar",
  स्क्रोल: "scroll",
  डार्क: "dark",
  लाइट: "light",
  मोड: "mode",
  थीम: "theme",
  साइडबार: "sidebar",
  पैन: "pan",
  जीएसटी: "gst",
  सिटी: "city",
  स्टेट: "state",
  एड्रेस: "address",
  पता: "address",
  शहर: "city",
  राज्य: "state",
  फोन: "phone",
  क्लासिक: "classic",
  टेम्पलेट: "template",
  कॉर्पोरेट: "corporate",
  बंद: "band",
  डिलीट: "delete",
  हटाओ: "hatao",
  हटा: "hatao",
  पहला: "pehla",
  दूसरा: "dusra",
  तीसरा: "teesra",
  चौथा: "chautha",
  वाला: "wala",
  तारीख: "date",
  डैशबोर्ड्स: "dashboard",
  ऐड: "add",
  एड: "add",
  पचास: "pachas",
};

const DEVANAGARI_DIGITS = "०१२३४५६७८९";

export function normalize(text: string): string {
  let s = text.normalize("NFKC").toLowerCase();
  s = s.replace(/[०-९]/g, (d) => String(DEVANAGARI_DIGITS.indexOf(d)));
  s = s.replace(/₹|\brs\b\.?|\brupees?\b|\brupaye\b|\brupay\b/g, " ");
  s = s.replace(/(\d),(?=\d{3}(?!\d))/g, "$1"); // 50,000 -> 50000
  s = s.replace(/(?<!\d)\.|\.(?!\d)/g, " "); // keep decimals only
  s = s.replace(/[^\p{L}\p{N}\p{M}\s,.]/gu, " ");
  s = s.replace(/,/g, " , ");
  return s.replace(/\s+/g, " ").trim();
}

function tokenize(text: string): string[] {
  const s = normalize(text);
  if (!s) return [];
  return s.split(" ").map((t) => DEVANAGARI[t] ?? t);
}

// ─── numbers ─────────────────────────────────────────────────────────────────

const WORD_NUMBERS: Record<string, number> = {
  ek: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, char: 4, chaar: 4, four: 4, paanch: 5, panch: 5, five: 5,
  chhe: 6, che: 6, six: 6, saat: 7, seven: 7, aath: 8, eight: 8, nau: 9, nine: 9, das: 10, ten: 10,
  bees: 20, twenty: 20, pachas: 50, fifty: 50,
};
const MULTIPLIERS: Record<string, number> = {
  hazaar: 1_000, hazar: 1_000, hajar: 1_000, thousand: 1_000, k: 1_000,
  lakh: 100_000, lac: 100_000, lakhs: 100_000, crore: 10_000_000, cr: 10_000_000,
  sau: 100, hundred: 100,
};
const SUFFIXED = /^(\d+(?:\.\d+)?)(k|lakh|lac|cr|crore|l)$/;
const NUMERIC = /^\d+(?:\.\d+)?$/;

/** First number in the tokens ("50 hazaar", "5k", "2 lakh 50 hazaar", "2000"); null when none. */
export function parseNumber(tokens: string[]): number | null {
  let total = 0;
  let cur: number | null = null;
  let found = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const suffixed = SUFFIXED.exec(t);
    if (suffixed) {
      const m = suffixed[2] === "l" ? 100_000 : MULTIPLIERS[suffixed[2]];
      if (cur != null) break;
      total += parseFloat(suffixed[1]) * m;
      found = true;
    } else if (NUMERIC.test(t)) {
      if (cur != null) break;
      cur = parseFloat(t);
      found = true;
    } else if (t in WORD_NUMBERS) {
      // "do" is a filler ("kar do") unless a multiplier follows it ("do hazaar").
      if (t === "do" && !((tokens[i + 1] ?? "") in MULTIPLIERS)) {
        if (found) break;
        continue;
      }
      if (cur != null) break;
      cur = WORD_NUMBERS[t];
      found = true;
    } else if (t in MULTIPLIERS && cur != null) {
      total += cur * MULTIPLIERS[t];
      cur = null;
    } else if (found) {
      break;
    }
  }
  if (!found) return null;
  return total + (cur ?? 0);
}

function isNumberToken(t: string): boolean {
  return NUMERIC.test(t) || SUFFIXED.test(t) || t in MULTIPLIERS || (t in WORD_NUMBERS && t !== "do");
}

// ─── keywords ────────────────────────────────────────────────────────────────

const FILLERS = new Set(["abhi", "isko", "ise", "ab", "please", "plz", "ye", "yeh", "bhi", "then", "phir", "fir", "aur", "and"]);
const CONNECTORS = new Set(["aur", "and", "then", "phir", "fir", ","]);

type Kind = "save" | "download" | "undo" | "redo" | "proforma" | "quantity" | "rate" | "client" | "items";
const KEYWORDS: Record<string, Kind> = {
  save: "save", sev: "save",
  download: "download", pdf: "download",
  undo: "undo", redo: "redo",
  proforma: "proforma", performa: "proforma",
  quantity: "quantity", qty: "quantity", quantiy: "quantity",
  rate: "rate", amount: "rate", price: "rate", prize: "rate",
  client: "client", customer: "client", party: "client",
  item: "items", items: "items",
};
/** "add" only means add-items when no stronger keyword is present. */
const WEAK_ITEMS = new Set(["add", "jodo", "jod"]);

const NAV_TARGETS: Record<string, string> = {
  dashboard: "/dashboard", dashboards: "/dashboard", home: "/dashboard",
  invoice: "/invoices", invoices: "/invoices", bill: "/invoices", bills: "/invoices",
  client: "/clients", clients: "/clients", customer: "/clients", customers: "/clients",
  setting: "/settings", settings: "/settings",
  item: "/items", items: "/items",
  calendar: "/calendar", calender: "/calendar",
};
/** Settings sub-tabs ("payments section"). Spoken alone or with "settings" they open that tab. */
const TAB_TARGETS: Record<string, string> = {
  profile: "profile", payment: "payments", payments: "payments", defaults: "defaults", default: "defaults",
  email: "email", mail: "email", account: "account",
};
const NEW_WORDS = new Set(["new", "naya", "nayi", "create", "banao", "make"]);
const NAV_FILLER = new Set([
  "mein", "me", "jao", "jaao", "open", "go", "to", "kholo", "khol", "page", "ko", "dikhao", "dikha", "show",
  "kar", "karo", "do", "le", "chalo", "chal", "the", "my", "ka", "ki", "pe", "par", "take", "mujhe", "ek", "a", "screen",
  "section", "tab", "kholiye", "jaiye", "karen", "on", "an",
]);

const TRIGGERS = new Set<string>([
  ...Object.keys(KEYWORDS), ...WEAK_ITEMS, ...Object.keys(NAV_TARGETS), ...NEW_WORDS,
  "go", "open", "kholo", "jao", "scroll", "sidebar", "theme", "template", "delete", "remove", "move",
]);

// ─── clause splitting ────────────────────────────────────────────────────────

/** Split at a connector only when a command word follows it, so item lists and names stay whole. */
function splitClauses(tokens: string[]): string[][] {
  const clauses: string[][] = [];
  let cur: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (CONNECTORS.has(t) && cur.length) {
      let j = i + 1;
      while (j < tokens.length && FILLERS.has(tokens[j]) && tokens[j] !== ",") j++;
      if (j < tokens.length && TRIGGERS.has(tokens[j])) {
        clauses.push(cur);
        cur = [];
        i = j - 1;
        continue;
      }
    }
    cur.push(t);
  }
  if (cur.length) clauses.push(cur);
  return clauses;
}

// ─── clause → action ─────────────────────────────────────────────────────────

// ─── shell + editor commands ─────────────────────────────────────────────────

const ADD_LEAD = new Set(["add", "jodo", "jod", "item", "items"]);

const SCROLL_UP = new Set(["up", "upar", "oopar", "above"]);
const SCROLL_DOWN = new Set(["down", "neeche", "niche", "nichey", "below"]);
const SCROLL_FILLER = new Set(["move", "little", "bit", "thoda", "sa", "some", "more", "slightly"]);

const DATE_FILLER = new Set(["open", "select", "show", "the", "date", "day", "on", "in", "of", "calendar", "calender", "mein", "me", "ko", "pe", "par", "kholo", "karo", "kar", "do"]);

/** "open 24th date on calendar", "select 24". */
function parseCalendarDate(core: string[]): VoiceAction | null {
  if (!core.some((t) => ["calendar", "calender", "date", "select"].includes(t))) return null;
  const rest = core.filter((t) => !DATE_FILLER.has(t));
  if (rest.length !== 1) return null;
  const day = Number(/^(\d{1,2})(?:st|nd|rd|th)?$/.exec(rest[0])?.[1] ?? 0);
  return day >= 1 && day <= 31 ? { type: "select_calendar_date", day } : null;
}

const DELETE_WORDS = new Set(["delete", "remove", "hatao"]);
const ROW_WORDS = new Set(["item", "items", "line", "row"]);
const ORDINALS: Record<string, number> = {
  first: 1, pehla: 1, pahla: 1, "1st": 1, one: 1,
  second: 2, dusra: 2, doosra: 2, "2nd": 2, two: 2,
  third: 3, teesra: 3, tisra: 3, "3rd": 3, three: 3,
  fourth: 4, chautha: 4, "4th": 4, four: 4,
};

/** Delete / targeted edit. These must never fall through to "add items". */
function parseLineEdit(tokens: string[]): VoiceAction | null {
  const raw = tokens.join(" ");
  if (tokens.some((t) => DELETE_WORDS.has(t)) && tokens.some((t) => ROW_WORDS.has(t))) {
    if (tokens.includes("last")) return { type: "delete_item", index: -1 };
    const n = tokens.map((t) => ORDINALS[t] ?? (/^\d{1,2}$/.test(t) ? Number(t) : 0)).find((v) => v > 0);
    return n ? { type: "delete_item", index: n - 1 } : { type: "unknown", raw };
  }
  const at = tokens.findIndex((t) => KEYWORDS[t] === "quantity" || KEYWORDS[t] === "rate");
  if (at < 0) return null;
  const isRate = KEYWORDS[tokens[at]] === "rate";
  const build = (value: number, index: number): VoiceAction =>
    isRate ? { type: "set_rate", rate: value, index } : { type: "set_quantity", quantity: value, index };
  const row = /\b(?:item|line|row) (\d{1,2})\b/.exec(raw);
  if (row) {
    const rest = raw.replace(row[0], " ").split(" ").filter(Boolean);
    const value = parseNumber(rest.slice(rest.findIndex((t) => KEYWORDS[t] === (isRate ? "rate" : "quantity")) + 1).filter((t) => t !== "to"));
    return value != null && Number(row[1]) > 0 ? build(value, Number(row[1]) - 1) : { type: "unknown", raw };
  }
  // "quantity 1 to 10" means line 1. A rate "50 to 60" is ambiguous, so it needs "item N".
  const after = tokens.slice(at + 1);
  if (!isRate && /^\d{1,2}$/.test(after[0] ?? "") && after[1] === "to") {
    const value = parseNumber(after.slice(2));
    if (value != null && Number(after[0]) > 0) return build(value, Number(after[0]) - 1);
  }
  return null;
}

function parseShellCommand(core: string[]): VoiceAction | null {
  const has = (...w: string[]) => w.some((x) => core.includes(x));
  const rest = core.filter((t) => !NAV_FILLER.has(t));
  if (has("sidebar")) {
    if (has("collapse", "close", "band", "hide", "chhota", "chota", "minimize")) return { type: "sidebar", collapsed: true };
    if (has("expand", "open", "kholo", "show", "bada", "maximize")) return { type: "sidebar", collapsed: false };
    return { type: "sidebar", collapsed: null };
  }
  if ((has("dark", "light") && has("mode")) || (has("toggle", "switch", "change") && has("theme"))) {
    return { type: "theme", mode: has("dark") ? "dark" : has("light") ? "light" : "toggle" };
  }
  if (rest.length === 1 && rest[0] === "theme") return { type: "theme", mode: "toggle" };
  if (has("scroll")) {
    if (has("top", "start", "beginning")) return { type: "scroll", to: "top" };
    if (has("bottom", "end", "last")) return { type: "scroll", to: "bottom" };
    if (has("up", "upar")) return { type: "scroll", to: "up" };
    return { type: "scroll", to: "down" };
  }
  const moving = rest.filter((t) => !SCROLL_FILLER.has(t));
  if (moving.length === 1 && (SCROLL_UP.has(moving[0]) || SCROLL_DOWN.has(moving[0]))) {
    return { type: "scroll", to: SCROLL_UP.has(moving[0]) ? "up" : "down" };
  }
  if (rest.length === 1 && (rest[0] === "top" || rest[0] === "bottom") && has("jao", "go", "to", "pe", "par")) {
    return { type: "scroll", to: rest[0] === "top" ? "top" : "bottom" };
  }
  return null;
}

const FIELD_WORDS: Record<string, ClientField> = {
  pan: "pan", pand: "pan", pend: "pan", pen: "pan", pann: "pan", paan: "pan",
  gst: "gstin", gstin: "gstin", gstn: "gstin",
  contact: "contact_person", contactperson: "contact_person",
  address: "address", adress: "address", pata: "address",
  city: "city", shehar: "city", sheher: "city",
  state: "state",
  pincode: "pincode", pin: "pincode", zip: "pincode", postal: "pincode",
  email: "email", mail: "email",
  phone: "phone", mobile: "phone",
};
const FIELD_LEAD = new Set([
  "the", "is", "it", "its", "s", "hai", "ka", "ki", "ko", "mein", "me", "to", "set", "section", "number", "no", "card", "code",
  "person", "name", "naam", "likho", "likh", "do", "kar", "karo", "died", "write", "right", "type", "enter", "equals", "equal", "id", "on", "of", "for", "that", "this", "kar", "dijiye", "dalo",
]);
const FIELD_TAIL = new Set(["kar", "karo", "do", "likho", "likh", "please", "hai", "kardo", "dalo"]);

function fieldValue(field: ClientField, words: string[]): string {
  switch (field) {
    case "pan":
    case "gstin":
      return words.join("").replace(/[^a-z0-9]/g, "").toUpperCase();
    case "pincode":
      return words.join("").replace(/\D/g, "");
    case "phone":
      return words.join("").replace(/[^\d+]/g, "");
    case "email":
      return words
        .map((w) => (w === "at" ? "@" : w === "dot" ? "." : w === "underscore" ? "_" : w === "dash" || w === "hyphen" ? "-" : w))
        .join("")
        .replace(/\s+/g, "");
    default:
      return capitalize(words.join(" ").replace(/\s+,/g, ",").replace(/,(?=\S)/g, ", ").trim());
  }
}

const TEMPLATE_RULES: [RegExp, string][] = [
  [/soft beauty|\brose\b/, "rose"],
  [/modern studio|\bstudio\b/, "studio"],
  [/minimal creative|\bcreative\b/, "creative"],
  [/friendly bakery|\bbakery\b/, "bakery"],
  [/soft pink|\bpink\b/, "pink_modern"],
  [/\belegant\b/, "elegant"],
  [/editorial lime|\blime\b/, "lime"],
  [/dynamic/, "dynamic"],
  [/\bcorporate\b/, "proforma-corporate"],
  [/\bclassic\b|\bdefault\b/, "default"],
];
const DUE_PRESETS = [0, 7, 15, 30];
const DUE_FILLER = new Set(["due", "date", "set", "kar", "karo", "do", "mein", "me", "ka", "payment", "terms", "net", "on", "hai", "the", "to", "days", "day", "din", "receipt", "likho", "ki"]);

/** Client fields, due-date preset and template switching. Null when the clause is none of these. */
function parseEditorCommand(tokens: string[]): VoiceAction | null {
  const clientAt = tokens.findIndex((t) => KEYWORDS[t] === "client");
  const joined = tokens.join(" ");

  // Template ("select proforma corporate", "template rose", "classic")
  const verb = tokens.some((t) => ["select", "switch", "use", "choose", "change", "set", "template", "apply"].includes(t));
  const wantsTemplate = tokens.includes("template") || tokens.includes("corporate") || tokens.includes("classic") || verb;
  if (wantsTemplate && clientAt < 0) {
    for (const [re, id] of TEMPLATE_RULES) if (re.test(joined)) return { type: "set_template", id };
  }

  // Due date preset ("due date 15 days", "on receipt", "30 days")
  if (tokens.includes("receipt")) return { type: "set_due", days: 0 };
  const hasDays = tokens.some((t) => ["days", "day", "din"].includes(t));
  if ((hasDays || tokens.includes("due") || tokens.includes("terms")) && tokens.every((t) => DUE_FILLER.has(t) || isNumberToken(t))) {
    const n = parseNumber(tokens.filter((t) => t !== "do"));
    if (n != null && DUE_PRESETS.includes(n)) return { type: "set_due", days: n };
  }

  // Client field ("pan ABCD", "city Gujarat")
  const fi = tokens.findIndex((t) => t in FIELD_WORDS);
  if (fi >= 0 && (clientAt < 0 || fi < clientAt)) {
    const field = FIELD_WORDS[tokens[fi]];
    const value = fieldValue(field, trim(tokens.slice(fi + 1), FIELD_LEAD, FIELD_TAIL));
    if (value) return { type: "set_field", field, value };
  }
  return null;
}

const ITEM_LEAD = new Set(["mein", "me", "likh", "likho", "do", "kar", "karo", "add", "item", "items", "dalo", "jodo", "jod", "ko", "ye", "these", "new", "naya", "nayi", "ek", "a"]);
const ITEM_TAIL = new Set(["kar", "karo", "do", "dalo", "likho", "likh", "please", "jodo", "add", "kardo"]);
const CLIENT_LEAD = new Set(["mein", "me", "likho", "likh", "do", "kar", "karo", "ka", "ki", "naam", "name", "set", "select", "change", "to", "hai", "ko", "ye"]);
const CLIENT_TAIL = new Set(["kar", "karo", "do", "likho", "likh", "select", "lagao", "set", "please"]);

function trim(tokens: string[], lead: Set<string>, tail: Set<string>): string[] {
  let a = 0;
  let b = tokens.length;
  while (a < b && lead.has(tokens[a])) a++;
  while (b > a && tail.has(tokens[b - 1])) b--;
  return tokens.slice(a, b);
}

function capitalize(s: string): string {
  return s.replace(/(^|\s)([a-z])/g, (_, sp: string, c: string) => sp + c.toUpperCase());
}

function splitNames(tokens: string[]): string[] {
  const names: string[] = [];
  let cur: string[] = [];
  for (const t of tokens) {
    if (t === "," || t === "aur" || t === "and") {
      if (cur.length) names.push(cur.join(" "));
      cur = [];
    } else cur.push(t);
  }
  if (cur.length) names.push(cur.join(" "));
  return names.map(capitalize);
}

function parseClause(tokens: string[]): VoiceAction {
  const raw = tokens.join(" ");
  const core = tokens.filter((t) => !FILLERS.has(t));

  // New invoice
  if (core.length && core.some((t) => NEW_WORDS.has(t)) && core.some((t) => NAV_TARGETS[t] === "/invoices") &&
      core.every((t) => NEW_WORDS.has(t) || NAV_TARGETS[t] === "/invoices" || NAV_FILLER.has(t))) {
    return { type: "navigate", path: "/invoices/new" };
  }

  const targeted = parseLineEdit(core) ?? parseCalendarDate(core);
  if (targeted) return targeted;

  // Scroll, theme and sidebar: whole-clause shell commands.
  const shell = parseShellCommand(core);
  if (shell) return shell;

  // Navigation: nothing but target words and fillers. "settings" + a tab name opens that tab.
  const navCore = core.some((t) => t === "defaults" || t === "default") ? core.filter((t) => t !== "invoice" && t !== "invoices") : core;
  const rest = navCore.filter((t) => !NAV_FILLER.has(t));
  if (rest.length && rest.every((t) => t in NAV_TARGETS || t in TAB_TARGETS)) {
    const tab = rest.map((t) => TAB_TARGETS[t]).find(Boolean);
    const plain = rest.find((t) => t in NAV_TARGETS && NAV_TARGETS[t] !== "/settings");
    if (tab && !plain) return { type: "navigate", path: `/settings?tab=${tab}` };
    if (!tab && plain) return { type: "navigate", path: NAV_TARGETS[plain] };
    if (!tab) return { type: "navigate", path: NAV_TARGETS[rest[0]] };
  }

  // Editor commands that don't start with a classic keyword: client fields, due date, template.
  // Skipped for "add ..." clauses so "add email marketing" stays an item.
  if (!ADD_LEAD.has(core[0] ?? "")) {
    const special = parseEditorCommand(tokens);
    if (special) return special;
  }
  // Earliest command keyword decides
  let idx = -1;
  let kind: Kind | null = null;
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] in KEYWORDS) {
      idx = i;
      kind = KEYWORDS[tokens[i]];
      break;
    }
  }
  if (kind == null) {
    const w = tokens.findIndex((t) => WEAK_ITEMS.has(t));
    if (w >= 0) {
      idx = w;
      kind = "items";
    }
  }

  // "50 hazaar", "5k", "2000 kar do": a bare amount sets the rate
  if (kind == null) {
    const body = core.filter((t) => !["kar", "karo", "do", "likho", "likh", "mein", "me", "set", "ka", "kardo"].includes(t) || isNumberToken(t));
    if (body.length && body.every(isNumberToken)) {
      const n = parseNumber(body);
      if (n != null) return { type: "set_rate", rate: n };
    }
    return { type: "unknown", raw };
  }

  const after = tokens.slice(idx + 1);
  switch (kind) {
    case "save":
      return { type: "save" };
    case "download":
      return { type: "download" };
    case "undo":
      return { type: "undo" };
    case "redo":
      return { type: "redo" };
    case "proforma": {
      if (tokens.some((t) => ["off", "band", "hatao", "disable", "remove", "nahi"].includes(t))) return { type: "toggle_proforma", value: false };
      if (tokens.some((t) => ["on", "chalu", "enable", "lagao"].includes(t))) return { type: "toggle_proforma", value: true };
      return { type: "toggle_proforma", value: null };
    }
    case "quantity": {
      const n = parseNumber(after);
      return n != null ? { type: "set_quantity", quantity: n } : { type: "unknown", raw };
    }
    case "rate": {
      const n = parseNumber(after);
      return n != null ? { type: "set_rate", rate: n } : { type: "unknown", raw };
    }
    case "client": {
      const name = capitalize(trim(after, CLIENT_LEAD, CLIENT_TAIL).join(" "));
      return name ? { type: "set_client", name } : { type: "unknown", raw };
    }
    case "items": {
      const names = splitNames(trim(after, ITEM_LEAD, ITEM_TAIL));
      return names.length ? { type: "add_items", names } : { type: "unknown", raw };
    }
  }
}

/** Parse one utterance into an ordered list of actions. Never throws. */
export function parseCommand(text: string): VoiceAction[] {
  try {
    const tokens = tokenize(text);
    if (!tokens.length) return [];
    return mergeNavigation(splitClauses(tokens).map(parseClause));
  } catch {
    return [{ type: "unknown", raw: text }];
  }
}

/** "go to settings and go to payments" is one trip: drop a bare /settings that a tab navigation follows. */
function mergeNavigation(actions: VoiceAction[]): VoiceAction[] {
  return actions.filter((a, i) => {
    const next = actions[i + 1];
    return !(a.type === "navigate" && a.path === "/settings" && next?.type === "navigate" && next.path.startsWith("/settings?"));
  });
}