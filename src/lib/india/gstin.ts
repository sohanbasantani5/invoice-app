/**
 * Extracts the 10-character PAN from a 15-character Indian GSTIN
 * (characters at 0-based index 2..12). Returns null if invalid/incomplete.
 */
export function extractPanFromGstin(gstin: string | null | undefined): string | null {
  const clean = (gstin ?? "").trim().toUpperCase();
  if (clean.length < 12) return null;
  const candidate = clean.slice(2, 12);
  return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(candidate) ? candidate : null;
}
