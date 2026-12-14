// Default notes for Proforma invoices. Applied only when the notes are empty or still the generic
// default, so anything the user typed is never overwritten.

export const PROFORMA_DEFAULT_NOTES = [
  "1. This is a proforma invoice issued for payment processing / advance payment reference.",
  "2. This document is not a Tax Invoice. A Tax Invoice will be issued as applicable.",
  "3. Subject to Palghar jurisdiction.",
].join("\n");

export const GENERIC_DEFAULT_NOTES = "Thank you for your business.";

export function isProformaInvoice(v: { is_proforma?: boolean | null; template_id?: string | null }): boolean {
  return Boolean(v.is_proforma) || v.template_id === "proforma-corporate";
}

/** The notes to switch to when an invoice becomes proforma, or null to leave them alone. */
export function proformaNotesFor(currentNotes: string | null | undefined): string | null {
  const t = (currentNotes ?? "").replace(/\r\n?/g, "\n").trim();
  if (t === "" || t.toLowerCase() === GENERIC_DEFAULT_NOTES.toLowerCase()) return PROFORMA_DEFAULT_NOTES;
  return null;
}
