/** Pure schema, prompt, and normalizer for the one-shot Text-to-Action invoice blueprint. */

export type TextPlanItem = {
  description: string;
  qty: number;
  unit: string;
  rate: number;
};

export type TextPlan = {
  intent: "create_invoice" | "edit_invoice";
  clientName: string | null;
  dueDays: number | null;
  template: string | null;
  proforma: boolean | null;
  items: TextPlanItem[];
  notes: string | null;
  roundOff: boolean | null;
  showEmail: boolean | null;
};

export type TextPlanRequest = {
  prompt: string;
  currentPath: string;
  savedClients: string[];
  savedTemplates?: string[];
};

export const TEXT_PLAN_SYSTEM_PROMPT = `You convert plain-English or Hinglish invoice instructions into ONE strict JSON object.
Return ONLY JSON (no markdown, no explanation, no extra keys) matching this exact schema:
{
  "intent": "create_invoice" | "edit_invoice",
  "clientName": string | null,
  "dueDays": number | null,
  "template": string | null,
  "proforma": boolean | null,
  "items": [{ "description": string, "qty": number, "unit": string, "rate": number }],
  "notes": string | null,
  "roundOff": boolean | null,
  "showEmail": boolean | null
}

Rules:
- Use "create_invoice" if the user asks to create/make/build/naya a new invoice (or is not already on an invoice editor page). Use "edit_invoice" if they ask to modify/update/change the current open invoice.
- Match clientName to the closest name in savedClients when clearly referring to one; otherwise keep the requested name.
- Match template to savedTemplates when mentioned (e.g. "Classic", "Proforma Corporate", "Minimal", "Modern", "Editorial"). Set null if not mentioned.
- Set proforma true if the user asks for a proforma invoice/quotation/estimate; false only if explicitly turned off; otherwise null.
- Indian amounts: 1 lakh / 1L = 100000, 1 hazaar / 1k = 1000, 1 crore = 10000000.
- If the user gives a TOTAL amount across qty > 1 (e.g. "2 projects, total 1 lakh"), divide to get unit rate: qty=2, rate=50000.
- If the user gives a per-unit rate (e.g. "2 projects at 50k each"), keep rate=50000, qty=2.
- "on receipt" / "today" -> dueDays: 0. "net 15" / "15 days due" -> dueDays: 15.
- Common units: "nos", "project", "hrs", "days", "month", "video", "reel", "episode", "design", "edit", "session", "piece".
- Use null for any optional field not mentioned by the user. Never invent notes, roundOff, or showEmail unless requested.`;

export function parseTextPlanRequest(body: unknown): TextPlanRequest | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const prompt = typeof b.prompt === "string" ? b.prompt.trim().slice(0, 1000) : "";
  if (!prompt) return null;
  const currentPath = typeof b.currentPath === "string" ? b.currentPath.trim().slice(0, 200) : "/";
  const savedClients = Array.isArray(b.savedClients)
    ? b.savedClients.filter((s): s is string => typeof s === "string" && s.trim().length > 0).map((s) => s.trim().slice(0, 80)).slice(0, 60)
    : [];
  const savedTemplates = Array.isArray(b.savedTemplates)
    ? b.savedTemplates.filter((s): s is string => typeof s === "string" && s.trim().length > 0).map((s) => s.trim().slice(0, 60)).slice(0, 30)
    : undefined;
  return { prompt, currentPath, savedClients, ...(savedTemplates?.length ? { savedTemplates } : {}) };
}

export function describeTextPlanRequest(req: TextPlanRequest): string {
  const parts = [`Current page: ${req.currentPath}`];
  if (req.savedClients.length) parts.push(`Saved clients: ${req.savedClients.join(", ")}`);
  if (req.savedTemplates?.length) parts.push(`Saved templates: ${req.savedTemplates.join(", ")}`);
  parts.push(`Instruction: ${req.prompt}`);
  return parts.join("\n");
}

const cleanStr = (v: unknown, max = 200): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim().slice(0, max);
  return t ? t : null;
};

const cleanBool = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);

const cleanNum = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v.replace(/[,\s₹]/g, ""));
    if (Number.isFinite(n)) return n;
  }
  return null;
};

/** Validates and normalizes untrusted LLM JSON into a safe TextPlan. */
export function sanitizeTextPlan(raw: unknown): TextPlan {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const intent = obj.intent === "edit_invoice" ? "edit_invoice" : "create_invoice";
  const rawDue = cleanNum(obj.dueDays);
  const dueDays = rawDue !== null ? Math.min(365, Math.max(0, Math.round(rawDue))) : null;

  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items: TextPlanItem[] = [];
  for (const entry of rawItems.slice(0, 20)) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    const description = cleanStr(e.description ?? e.name, 140) ?? "Item";
    const qtyNum = cleanNum(e.qty ?? e.quantity);
    const qty = qtyNum !== null && qtyNum > 0 ? Math.round(qtyNum * 100) / 100 : 1;
    const rateNum = cleanNum(e.rate ?? e.price);
    const rate = rateNum !== null && rateNum >= 0 ? Math.round(rateNum * 100) / 100 : 0;
    const unit = cleanStr(e.unit, 24)?.toLowerCase() ?? "nos";
    items.push({ description, qty, unit, rate });
  }

  return {
    intent,
    clientName: cleanStr(obj.clientName, 100),
    dueDays,
    template: cleanStr(obj.template, 60),
    proforma: cleanBool(obj.proforma),
    items,
    notes: cleanStr(obj.notes, 400),
    roundOff: cleanBool(obj.roundOff),
    showEmail: cleanBool(obj.showEmail),
  };
}
