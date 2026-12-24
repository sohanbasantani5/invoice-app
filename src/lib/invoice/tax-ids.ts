/** Demo values used only as input placeholders. They must never become invoice data. */
const DEMO_TAX_IDS = new Set(["27ABCDE1234F1Z0", "ABCDE1234F"]);

export function isDemoTaxId(value: string | null | undefined): boolean {
  const normalized = (value ?? "").replace(/\s+/g, "").toUpperCase();
  return DEMO_TAX_IDS.has(normalized);
}

/** Empty, whitespace-only and demo GSTIN/PAN values are treated as absent. */
export function cleanTaxId(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed || isDemoTaxId(trimmed)) return null;
  return trimmed;
}
