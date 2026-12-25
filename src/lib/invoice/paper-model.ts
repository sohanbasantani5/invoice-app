// Everything printed on the invoice, already formatted. Both InvoicePaper (HTML preview)
// and InvoicePdf render ONLY from this model, so preview and PDF always say the same thing.

import type { CalcResult } from "./calc";
import type { InvoiceDocument } from "./types";
import { DOC_TITLES, footerLine } from "./doc-type";
import { amountInWords, inrWords } from "./words";
import { ACCENTS } from "./template-tokens";
import { buildSignatureState, type SignatureState } from "./signature";
import { extractPanFromGstin } from "@/lib/india/gstin";
import { stateLabel, stateName } from "@/lib/india/states";
import { formatDate, formatMoney } from "@/lib/format";
import { formatClientAddressLines } from "@/lib/address/format-client-address";
import { cleanTaxId } from "./tax-ids";

export { formatClientAddressLines } from "@/lib/address/format-client-address";

export type PaperParty = { label: string; name: string; lines: string[]; codes: string[] };
export type PaperRow = {
  n: number;
  name: string;
  description: string | null;
  sac: string | null;
  qty: string;
  rate: string;
  discount: string;
  taxable: string;
  gst: string;
  amount: string;
};
export type TotalRow = { label: string; value: string; strong?: boolean; accent?: boolean; rule?: boolean };

export type ProformaCorporateData = {
  isProforma: boolean;
  title: string;
  subtitle: string | null;
  supplier: {
    name: string;
    addressLines: string[];
    stateName: string | null;
    stateCode: string | null;
    contact: string | null;
    email: string | null;
    pan: string | null;
    gstin: string | null;
  };
  billTo: {
    name: string;
    addressLines: string[];
    gstin: string | null;
    pan: string | null;
    stateName: string | null;
    stateCode: string | null;
  };
  detailsLabel: string;
  details: { label: string; value: string }[];
  taxRows: { label: string; value: string }[];
  totalLabel: string;
  totalValue: string;
  settlementRows: { label: string; value: string }[];
  amountInWords: string;
  taxInWords: string | null;
  bank: {
    name: string | null;
    accountNumber: string | null;
    branch: string | null;
    ifsc: string | null;
  };
  signatoryDesignation: string | null;
  showStampName: boolean;
  stampName: string | null;
  footerCaption: string;
};

export type PaperModel = {
  accent: string;
  accentSoft: string;
  title: string;
  number: string;
  cancelled: boolean;
  seller: { name: string; legalName: string | null; lines: string[]; codes: string | null; contact: string | null };
  meta: { label: string; value: string }[];
  billTo: PaperParty;
  shipTo: PaperParty | null;
  showDiscount: boolean;
  showGst: boolean;
  rows: PaperRow[];
  totals: TotalRow[];
  words: string;
  payment: { lines: { label: string; value: string }[]; upiText: string | null; upiCaption: string | null };
  notes: string | null;
  terms: string | null;
  /** Signature area, or the electronic-document notice when it is switched off. */
  signature: SignatureState;
  footer: string;
  template_id: string;
  corporate?: ProformaCorporateData;
};

const join = (parts: (string | null | undefined)[], sep = ", ") =>
  parts.map((p) => (p ?? "").trim()).filter(Boolean).join(sep);

function qtyText(q: number, unit: string | null | undefined): string {
  const n = Number.isInteger(q) ? String(q) : String(Number(q.toFixed(3)));
  return unit && unit !== "nos" ? `${n} ${unit}` : n;
}

/** upi://pay link for the scan-to-pay QR (01 §6). Null when there's nothing to pay or no UPI ID. */
export function upiLink(doc: InvoiceDocument, amountPaise: number): string | null {
  const pa = doc.seller.upi_id?.trim();
  if (!pa || amountPaise <= 0 || doc.currency !== "INR") return null;
  const p = new URLSearchParams({
    pa,
    pn: (doc.seller.business_name ?? doc.seller.legal_name ?? "").slice(0, 50),
    am: (amountPaise / 100).toFixed(2),
    cu: "INR",
    tn: doc.invoice_number || "Invoice",
  });
  return `upi://pay?${p.toString().replace(/\+/g, "%20")}`;
}

export function buildPaperModel(doc: InvoiceDocument, calc: CalcResult): PaperModel {
  const money = (p: number) => formatMoney(p, doc.currency);
  const plain = (p: number) => money(p).replace(/^[^\d-]+/, "");
  const accent = ACCENTS[doc.seller.template_accent ?? "pine"] ?? ACCENTS.pine;
  const s = doc.seller;
  const b = doc.buyer;
  const buyerGstin = cleanTaxId(b.gstin);
  const buyerPan = cleanTaxId(b.pan);
  const sellerGstin = (s.gstin ?? "").trim();
  const sellerPan = (s.pan ?? "").trim();
  const taxInvoice = doc.doc_type === "tax_invoice";

  const meta = [
    { label: "Invoice date", value: formatDate(doc.issue_date) || "—" },
    { label: "Due date", value: formatDate(doc.due_date) || "On receipt" },
    { label: "Place of supply", value: stateLabel(doc.place_of_supply_code) || "—" },
  ];
  if (taxInvoice) meta.push({ label: "Reverse charge", value: doc.reverse_charge ? "Yes" : "No" });
  if (doc.reference) meta.push({ label: "Reference", value: doc.reference });

  const billTo: PaperParty = {
    label: "Bill to",
    name: b.name || "Client name",
    lines: [
      b.contact_person ? `Attn: ${b.contact_person}` : "",
      ...formatClientAddressLines(
        {
          address_line1: b.address_line1,
          address_line2: b.address_line2,
          city: b.city,
          pincode: b.pincode,
          state_code: b.state_code,
          country: b.country,
        },
        {
          stateLine: b.state_code ? `State: ${stateLabel(b.state_code)}` : null,
          includeCountry: !b.state_code,
        },
      ),
      // Opt-in per invoice; the corporate Proforma template has its own BILL TO and is not affected.
      doc.show_client_email && b.email?.trim() ? b.email.trim() : "",
    ].filter(Boolean),
    codes: [buyerGstin ? `GSTIN ${buyerGstin}` : "", buyerPan ? `PAN ${buyerPan}` : ""].filter(Boolean),
  };
  const st = doc.ship_to;
  const shipTo: PaperParty | null =
    st && (st.address_line1 || st.name)
      ? {
          label: "Ship to / place of delivery",
          name: st.name || b.name || "",
          lines: [join([st.address_line1, st.address_line2]), join([st.city, st.pincode], " "), st.state_code ? `State: ${stateLabel(st.state_code)}` : ""].filter(Boolean),
          codes: [],
        }
      : null;

  const rows: PaperRow[] = doc.lines
    .map((l, i) => ({ l, c: calc.lines[i] }))
    .filter(({ l }) => l.name.trim() !== "")
    .map(({ l, c }, i) => ({
      n: i + 1,
      name: l.name,
      description: l.description ?? null,
      sac: l.sac_hsn ?? null,
      qty: qtyText(l.quantity, l.unit),
      rate: plain(l.rate_paise),
      discount: c.discount ? plain(c.discount) : "—",
      taxable: plain(c.taxable),
      gst: `${c.gstRate}%`,
      amount: plain(c.amount),
    }));

  // Billing section (unchanged): Subtotal → GST → Total.
  const totals: TotalRow[] = [{ label: "Subtotal", value: money(calc.subtotal) }];
  if (calc.discount) totals.push({ label: "Discount", value: `− ${money(calc.discount)}` });
  if (calc.discount || calc.hasTax) totals.push({ label: "Taxable value", value: money(calc.taxable) });
  for (const t of calc.byRate) {
    if (calc.intraState) {
      totals.push({ label: `CGST ${t.rate / 2}%`, value: money(t.cgst) });
      totals.push({ label: `SGST ${t.rate / 2}%`, value: money(t.sgst) });
    } else {
      totals.push({ label: `IGST ${t.rate}%`, value: money(t.igst) });
    }
  }
  if (calc.roundOff) totals.push({ label: "Round off", value: `${calc.roundOff > 0 ? "+" : "−"} ${money(Math.abs(calc.roundOff))}` });
  totals.push({ label: "Total", value: money(calc.total), strong: true, rule: true });

  // Payment Settlement section directly below Total: shown when anything has been paid/withheld.
  // Standard accounting order: TDS deducted → Amount paid → Balance due.
  const amountPaid = Math.max(0, calc.amountPaid);
  const tdsDeducted = Math.max(0, doc.tds_paise ?? 0);
  const balanceDue = Math.max(0, calc.total - amountPaid - tdsDeducted);
  if (amountPaid > 0 || tdsDeducted > 0) {
    if (tdsDeducted > 0) {
      const pct = doc.tds_rate > 0 ? ` (${Number(doc.tds_rate)}%)` : "";
      totals.push({ label: `TDS deducted${pct}`, value: `− ${money(tdsDeducted)}` });
    }
    if (amountPaid > 0) totals.push({ label: "Amount paid", value: `− ${money(amountPaid)}` });
    totals.push({ label: "Balance due", value: money(balanceDue), strong: true, accent: true, rule: true });
  }

  const payLines: { label: string; value: string }[] = [];
  if (doc.show_bank) {
    if (s.bank_name) payLines.push({ label: "Bank", value: s.bank_name });
    if (s.bank_account_name) payLines.push({ label: "A/C name", value: s.bank_account_name });
    if (s.bank_account_number) payLines.push({ label: "A/C no.", value: s.bank_account_number });
    if (s.bank_ifsc) payLines.push({ label: "IFSC", value: s.bank_ifsc });
  }
  if (s.upi_id) payLines.push({ label: "UPI", value: s.upi_id });
  const upiText = doc.show_upi_qr && doc.status !== "paid" && doc.status !== "cancelled" ? upiLink(doc, balanceDue) : null;

  const sellerName = s.business_name || s.legal_name || "Your business name";
  const isProforma = Boolean(doc.is_proforma || doc.template_id === "proforma-corporate");
  const corpTitle = isProforma ? "PROFORMA INVOICE" : doc.doc_type === "tax_invoice" ? "TAX INVOICE" : "INVOICE";
  const corpDetails: { label: string; value: string }[] = [
    { label: isProforma ? "Proforma Date:" : "Invoice Date:", value: formatDate(doc.issue_date) || "—" },
  ];
  if (doc.reference) corpDetails.push({ label: "Reference Tax Invoice No.:", value: doc.reference });
  if (doc.reference_date) corpDetails.push({ label: "Reference Date:", value: formatDate(doc.reference_date) || "—" });
  if (isProforma) {
    const shortInvNo =
      s.proforma_invoice_no ||
      (doc.invoice_number?.includes("/")
        ? doc.invoice_number.split("/").pop()?.replace(/^0+(?=\d)/, "")
        : doc.invoice_number) ||
      "—";
    corpDetails.push({ label: "PI No.:", value: s.pi_number || `PI-${shortInvNo}` });
    corpDetails.push({ label: "Invoice No.:", value: shortInvNo });
  } else {
    corpDetails.push({ label: "Invoice No.:", value: doc.invoice_number || "—" });
    if (doc.due_date) {
      corpDetails.push({ label: "Due Date:", value: formatDate(doc.due_date) || "—" });
    }
  }

  const corpTaxRows: { label: string; value: string }[] = [];
  for (const t of calc.byRate) {
    if (calc.intraState) {
      corpTaxRows.push({ label: `CGST @ ${t.rate / 2}%`, value: plain(t.cgst) });
      corpTaxRows.push({ label: `SGST @ ${t.rate / 2}%`, value: plain(t.sgst) });
    } else {
      corpTaxRows.push({ label: `IGST @ ${t.rate}%`, value: plain(t.igst) });
    }
  }

  const corpSettlementRows: { label: string; value: string }[] = [];
  if (!isProforma && (amountPaid > 0 || tdsDeducted > 0)) {
    if (tdsDeducted > 0) {
      const pct = doc.tds_rate > 0 ? ` (${Number(doc.tds_rate)}%)` : "";
      corpSettlementRows.push({ label: `TDS Deducted${pct}`, value: plain(tdsDeducted) });
    }
    if (amountPaid > 0) corpSettlementRows.push({ label: "Amount Paid", value: plain(amountPaid) });
    corpSettlementRows.push({ label: "Balance Due", value: plain(balanceDue) });
  }

  const totalTaxPaise = calc.byRate.reduce((sum, t) => sum + t.cgst + t.sgst + t.igst, 0);
  const corporate: ProformaCorporateData = {
    isProforma,
    title: corpTitle,
    subtitle: isProforma ? "For payment processing only - not a Tax Invoice" : null,
    supplier: {
      name: (s.legal_name || s.business_name || "Your business name").toUpperCase(),
      addressLines: [
        s.address_line1,
        s.address_line2,
        join([s.city, s.pincode], " "),
        s.state_code ? `${stateName(s.state_code) ?? ""}, India`.replace(/^, /, "") : "India",
      ].filter((x): x is string => Boolean(x && x.trim())),
      stateName: stateName(s.state_code) ?? null,
      stateCode: s.state_code || null,
      contact: s.phone || null,
      email: s.email || null,
      pan: s.pan || extractPanFromGstin(s.gstin) || null,
      gstin: s.gstin || null,
    },
    billTo: {
      name: (b.name || "Client name").toUpperCase(),
      addressLines: formatClientAddressLines(
        {
          address_line1: b.address_line1,
          address_line2: b.address_line2,
          city: b.city,
          pincode: b.pincode,
          state_code: b.state_code,
          country: b.country,
        },
        // The corporate template prints State and State Code in its detail column.
        { includeState: false },
      ),
      gstin: buyerGstin,
      pan: buyerPan || extractPanFromGstin(buyerGstin) || null,
      stateName: stateName(b.state_code) ?? null,
      stateCode: b.state_code || null,
    },
    detailsLabel: isProforma ? "PROFORMA DETAILS" : "INVOICE DETAILS",
    details: corpDetails,
    taxRows: corpTaxRows,
    totalLabel: isProforma ? "Total Proforma Amount" : "Total Invoice Amount",
    totalValue: plain(calc.total),
    settlementRows: corpSettlementRows,
    amountInWords: doc.currency === "INR" ? inrWords(calc.total) : amountInWords(calc.total, doc.currency),
    taxInWords: totalTaxPaise > 0 ? (doc.currency === "INR" ? inrWords(totalTaxPaise) : amountInWords(totalTaxPaise, doc.currency)) : null,
    bank: {
      name: doc.show_bank ? s.bank_name || null : null,
      accountNumber: doc.show_bank ? s.bank_account_number || null : null,
      branch: doc.show_bank ? s.bank_branch || null : null,
      ifsc: doc.show_bank ? s.bank_ifsc || null : null,
    },
    signatoryDesignation: s.signatory_designation || null,
    showStampName: Boolean(s.show_stamp_name),
    stampName: s.company_stamp || (s.legal_name || s.business_name || "Your business name").toUpperCase(),
    footerCaption: isProforma ? "Computer-generated Proforma Invoice" : "Computer-generated Invoice",
  };

  return {
    accent: accent.hex,
    accentSoft: accent.soft,
    title: DOC_TITLES[doc.doc_type],
    number: doc.invoice_number || "—",
    cancelled: doc.status === "cancelled",
    seller: {
      name: sellerName,
      legalName: s.legal_name && s.legal_name !== s.business_name ? s.legal_name : null,
      lines: [join([s.address_line1, s.address_line2]), join([s.city, s.pincode], " "), s.state_code ? stateLabel(s.state_code) : ""].filter(Boolean),
      // Seller GSTIN/PAN are the business's own identifiers: only trimmed, never run through the
      // demo-placeholder guard that cleans client data (that guard must not strip a real GSTIN).
      codes: join([sellerGstin ? `GSTIN ${sellerGstin}` : "", sellerPan ? `PAN ${sellerPan}` : ""], "  ·  ") || null,
      // Standard templates: email and phone print only when the business opted in.
      contact: join([s.show_seller_email === true ? s.email : null, s.show_seller_phone === true ? s.phone : null], "  ·  ") || null,
    },
    meta,
    billTo,
    shipTo,
    showDiscount: calc.hasDiscount,
    showGst: calc.hasTax,
    rows,
    totals,
    words: amountInWords(calc.total, doc.currency),
    payment: {
      lines: payLines,
      upiText,
      upiCaption: null,
    },
    notes: doc.notes ?? null,
    terms: doc.terms ?? null,
    signature: buildSignatureState(doc.show_signature, sellerName),
    footer: footerLine(doc.doc_type, s.gst_status),
    template_id: doc.template_id || "default",
    corporate,
  };
}
