// Proforma Corporate per-invoice seller overrides. One merge used by the editor preview, the
// editor's PDF download, and every saved-invoice view (view, print, email), so they all agree.

import type { SellerOverride, SellerSnapshot } from "./types";

export const PROFORMA_TEMPLATE_ID = "proforma-corporate";

const clean = (v: string | null | undefined) => {
  const t = (v ?? "").trim();
  return t === "" ? null : t;
};

/** The override as stored on the invoice (trimmed; empty strings dropped). */
export function normalizeSellerOverride(ov: SellerOverride | null | undefined): SellerOverride | null {
  if (!ov) return null;
  return {
    business_name: clean(ov.business_name),
    company_stamp: clean(ov.company_stamp),
    show_stamp_name: Boolean(ov.show_stamp_name),
    signatory_designation: clean(ov.signatory_designation),
    pi_number: clean(ov.pi_number),
    proforma_invoice_no: clean(ov.proforma_invoice_no),
  };
}

/** Seller as the Proforma Corporate template should print it. Other templates get the seller unchanged. */
export function applySellerOverride(
  seller: SellerSnapshot,
  override: SellerOverride | null | undefined,
  templateId: string | null | undefined,
): SellerSnapshot {
  if (!override || templateId !== PROFORMA_TEMPLATE_ID) return seller;
  const merged: SellerSnapshot = { ...seller };
  const name = clean(override.business_name)?.replace(/^For\s+/i, "");
  if (name) {
    merged.business_name = name;
    merged.legal_name = name;
  }
  const designation = clean(override.signatory_designation);
  if (designation) merged.signatory_designation = designation;
  const stamp = clean(override.company_stamp);
  if (stamp) merged.company_stamp = stamp;
  const pi = clean(override.pi_number);
  if (pi) merged.pi_number = pi;
  const invNo = clean(override.proforma_invoice_no);
  if (invNo) merged.proforma_invoice_no = invNo;
  merged.show_stamp_name = Boolean(override.show_stamp_name);
  return merged;
}

/** Form values for the editor's override fields, from a saved seller snapshot. */
export function sellerOverrideToForm(ov: SellerOverride | null | undefined) {
  if (!ov) return undefined;
  return {
    business_name: ov.business_name ?? "",
    company_stamp: ov.company_stamp ?? "",
    show_stamp_name: Boolean(ov.show_stamp_name),
    signatory_designation: ov.signatory_designation ?? "",
    pi_number: ov.pi_number ?? "",
    proforma_invoice_no: ov.proforma_invoice_no ?? "",
  };
}
