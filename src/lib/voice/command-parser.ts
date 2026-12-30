/**
 * Voice command parser. Pure and synchronous: text in, ordered actions out. No network, no DOM.
 * Understands English plus romanized and Devanagari Hinglish, and chained commands
 * ("save kar do aur download pe click kar do").
 */

export type VoiceAction =
  | { type: "navigate"; path: string }
  | { type: "add_items"; names: string[] }
  | { type: "set_rate"; rate: number }
  | { type: "set_quantity"; quantity: number }
  | { type: "set_client"; name: string }
  | { type: "save" }
  | { type: "download" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "toggle_proforma"; value: boolean | null }
  | { type: "unknown"; raw: string };

/** Actions the invoice editor handles (everything except navigation and unknown). */
export type EditorVoiceAction = Exclude<VoiceAction, { type: "navigate" } | { type: "unknown" }>;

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
  dashboard: "/dashboard", home: "/dashboard",
  invoice: "/invoices", invoices: "/invoices", bill: "/invoices", bills: "/invoices",
  client: "/clients", clients: "/clients", customer: "/clients", customers: "/clients",
  setting: "/settings", settings: "/settings",
};
const NEW_WORDS = new Set(["new", "naya", "nayi", "create", "banao", "make"]);
const NAV_FILLER = new Set([
  "mein", "me", "jao", "jaao", "open", "go", "to", "kholo", "khol", "page", "ko", "dikhao", "dikha", "show",
  "kar", "karo", "do", "le", "chalo", "chal", "the", "my", "ka", "ki", "pe", "par", "take", "mujhe", "ek", "a", "screen",
]);

const TRIGGERS = new Set<string>([
  ...Object.keys(KEYWORDS), ...WEAK_ITEMS, ...Object.keys(NAV_TARGETS), ...NEW_WORDS,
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

  // Navigation: nothing but target words and fillers
  const rest = core.filter((t) => !NAV_FILLER.has(t));
  if (rest.length && rest.every((t) => t in NAV_TARGETS)) {
    return { type: "navigate", path: NAV_TARGETS[rest[0]] };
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
    return splitClauses(tokens).map(parseClause);
  } catch {
    return [{ type: "unknown", raw: text }];
  }
}
