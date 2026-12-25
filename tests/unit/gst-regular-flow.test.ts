import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fileURLToPath } from "node:url";
import { renderToBuffer } from "@react-pdf/renderer";
import { PDFParse } from "pdf-parse";
import { RosePaper } from "@/components/invoice/templates/rose-paper";
import { RosePdf } from "@/components/invoice/templates/rose-pdf";
import { setPdfFontBase } from "@/components/invoice/templates/pdf-parts";
import { addressTaxSchema } from "@/lib/validation/profile";
import { legacyFromBusiness, overlayProfile, splitProfileValues, type BusinessProfileRow } from "@/lib/profile/mapping";
import { calcDocument, sellerFromProfile } from "@/lib/invoice/document";
import { allowedDocTypes, chargesTax, defaultDocType, reconcileDocType } from "@/lib/invoice/doc-type";
import { buildPaperModel } from "@/lib/invoice/paper-model";
import type { InvoiceDocument, SellerSnapshot } from "@/lib/invoice/types";
import type { ProfileRow } from "@/types/database";

const REAL_GSTIN = "27AAECS7931B1ZG";
const DEMO_GSTIN = "27ABCDE1234F1Z0"; // also the input placeholder: must never be stripped from the seller
const EMAIL = "me@acme.test";
const PHONE = "9999999999";

// ─── Settings → storage → seller ────────────────────────────────────────────

const legacyRow = {
  user_id: "11111111-1111-4111-8111-111111111111",
  business_name: "Acme",
  email: EMAIL,
  phone: PHONE,
  state_code: "27",
  gst_status: "unregistered",
  gstin: null,
  pan: null,
  invoice_prefix: "INV",
  default_template_id: "default",
} as unknown as ProfileRow;

function businessRow(over: Partial<BusinessProfileRow> = {}): BusinessProfileRow {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    user_id: legacyRow.user_id,
    profile_label: "Acme",
    business_name: "Acme",
    legal_name: null,
    gst_status: "unregistered",
    gstin: null,
    pan: null,
    state_code: "27",
    phone: PHONE,
    email: EMAIL,
    invoice_prefix: "INV",
    default_template_id: "default",
    is_default: true,
    ...over,
  } as BusinessProfileRow;
}

describe("Settings: Regular + GSTIN is validated, normalised and mapped to both tables", () => {
  const typed = {
    address_line1: "Flat 4",
    address_line2: "",
    city: "Mumbai",
    state_code: "27",
    pincode: "",
    gst_status: "regular",
    gstin: " 27aaecs 7931b1zg ", // lower case and stray spaces, as typed
    pan: "",
  };

  it("trims and upper-cases the GSTIN and keeps the status", () => {
    const parsed = addressTaxSchema.parse(typed);
    expect(parsed.gst_status).toBe("regular");
    expect(parsed.gstin).toBe(REAL_GSTIN);
    expect(parsed.pan).toBeNull();
  });

  it("splits gst_status and gstin into the business_profiles columns, not the user-level row", () => {
    const { business, user } = splitProfileValues(addressTaxSchema.parse(typed) as Partial<ProfileRow>);
    expect(business.gst_status).toBe("regular");
    expect(business.gstin).toBe(REAL_GSTIN);
    expect(business.state).toBe("Maharashtra");
    expect(user).not.toHaveProperty("gst_status");
    expect(user).not.toHaveProperty("gstin");
  });

  it("mirrors the saved columns back to the legacy profiles row", () => {
    const { business } = splitProfileValues(addressTaxSchema.parse(typed) as Partial<ProfileRow>);
    const mirrored = legacyFromBusiness(business);
    expect(mirrored.gst_status).toBe("regular");
    expect(mirrored.gstin).toBe(REAL_GSTIN);
  });

  it("the active profile wins over a stale legacy row, so /invoices/new sees Regular and the GSTIN", () => {
    const profile = overlayProfile(legacyRow, businessRow({ gst_status: "regular", gstin: REAL_GSTIN }));
    expect(profile.gst_status).toBe("regular");
    expect(profile.gstin).toBe(REAL_GSTIN);
    const seller = sellerFromProfile(profile);
    expect(seller.gst_status).toBe("regular");
    expect(seller.gstin).toBe(REAL_GSTIN);
    expect(defaultDocType(seller.gst_status)).toBe("tax_invoice");
  });

  it("a Not registered profile never carries a stored GSTIN onto the invoice", () => {
    const seller = sellerFromProfile(overlayProfile(legacyRow, businessRow({ gst_status: "unregistered", gstin: REAL_GSTIN })));
    expect(seller.gstin).toBeNull();
  });
});

// ─── Paper model per GST status ─────────────────────────────────────────────

function seller(over: Partial<SellerSnapshot> = {}): SellerSnapshot {
  return {
    business_name: "Acme",
    gst_status: "regular",
    gstin: REAL_GSTIN,
    pan: "AAECS7931B",
    state_code: "27",
    address_line1: "Flat 4",
    city: "Mumbai",
    email: EMAIL,
    phone: PHONE,
    template_accent: "pine",
    ...over,
  };
}

function doc(over: Partial<InvoiceDocument> = {}): InvoiceDocument {
  return {
    doc_type: "tax_invoice",
    status: "draft",
    invoice_number: "INV/030",
    issue_date: "2026-10-08",
    due_date: null,
    place_of_supply_code: "27",
    reverse_charge: false,
    currency: "INR",
    seller: seller(),
    buyer: { name: "Client", state_code: "27", country: "India" },
    lines: [{ name: "Service", quantity: 1, rate_paise: 1000_00, discount_paise: 0, gst_rate: 18 }],
    round_off_enabled: false,
    tds_enabled: false,
    tds_rate: 0,
    tds_label: "TDS",
    tds_paise: 0,
    amount_paid_paise: 0,
    notes: null,
    terms: null,
    show_bank: false,
    show_upi_qr: false,
    show_signature: false,
    template_id: "default",
    ...over,
  };
}

const model = (d: InvoiceDocument) => buildPaperModel(d, calcDocument(d));
const labels = (d: InvoiceDocument) => model(d).totals.map((t) => t.label);

describe("Regular seller: TAX INVOICE with the seller GSTIN and GST rows", () => {
  it("titles the document TAX INVOICE and prints the seller GSTIN", () => {
    const m = model(doc());
    expect(m.title).toBe("TAX INVOICE");
    expect(m.seller.codes).toContain(`GSTIN ${REAL_GSTIN}`);
  });

  it("prints the GSTIN while the seller email and phone stay hidden by default", () => {
    const m = model(doc());
    expect(m.seller.codes).toContain(`GSTIN ${REAL_GSTIN}`);
    expect(m.seller.contact).toBeNull();
  });

  it("charges CGST + SGST when the seller state equals the place of supply", () => {
    const l = labels(doc({ place_of_supply_code: "27" }));
    expect(l).toEqual(expect.arrayContaining(["CGST 9%", "SGST 9%"]));
    expect(l.some((x) => x.startsWith("IGST"))).toBe(false);
    expect(model(doc()).showGst).toBe(true);
  });

  it("charges IGST when the place of supply is another state", () => {
    const l = labels(doc({ place_of_supply_code: "29" }));
    expect(l).toContain("IGST 18%");
    expect(l.some((x) => x.startsWith("CGST") || x.startsWith("SGST"))).toBe(false);
  });

  it("does not run the seller GSTIN through the demo-placeholder guard", () => {
    const m = model(doc({ seller: seller({ gstin: DEMO_GSTIN }) }));
    expect(m.seller.codes).toContain(`GSTIN ${DEMO_GSTIN}`);
  });

  it("still strips that demo value from the client side", () => {
    const m = model(doc({ buyer: { name: "Client", state_code: "27", country: "India", gstin: DEMO_GSTIN } }));
    expect(m.billTo.codes.join(" ")).not.toContain("GSTIN");
  });

  it("prints no empty GSTIN line for a blank or whitespace-only seller GSTIN", () => {
    expect(model(doc({ seller: seller({ gstin: "   ", pan: null }) })).seller.codes).toBeNull();
    expect(model(doc({ seller: seller({ gstin: "", pan: null }) })).seller.codes).toBeNull();
    expect(model(doc({ seller: seller({ gstin: "  ", pan: "AAECS7931B" }) })).seller.codes).toBe("PAN AAECS7931B");
  });

  it("shows the seller email and phone only when opted in", () => {
    const on = model(doc({ seller: seller({ show_seller_email: true, show_seller_phone: true }) }));
    expect(on.seller.contact).toBe(`${EMAIL}  ·  ${PHONE}`);
    expect(on.seller.codes).toContain(`GSTIN ${REAL_GSTIN}`);
  });
});

describe("Composition and Not registered behave as intended", () => {
  const composition = () =>
    doc({ doc_type: "bill_of_supply", seller: seller({ gst_status: "composition", gstin: REAL_GSTIN }) });
  const unregistered = () =>
    doc({ doc_type: "invoice", seller: seller({ gst_status: "unregistered", gstin: null, pan: null }) });

  it("Composition prints BILL OF SUPPLY and charges no tax even if a line carries a GST rate", () => {
    const m = model(composition());
    expect(m.title).toBe("BILL OF SUPPLY");
    expect(m.showGst).toBe(false);
    expect(labels(composition())).toEqual(["Subtotal", "Total"]);
    expect(chargesTax("bill_of_supply", "composition")).toBe(false);
  });

  it("Not registered prints INVOICE with no GST rows and no seller GSTIN", () => {
    const m = model(unregistered());
    expect(m.title).toBe("INVOICE");
    expect(m.showGst).toBe(false);
    expect(labels(unregistered())).toEqual(["Subtotal", "Total"]);
    expect(m.seller.codes).toBeNull();
  });

  it("each status defaults to its own document type", () => {
    expect(defaultDocType("regular")).toBe("tax_invoice");
    expect(defaultDocType("composition")).toBe("bill_of_supply");
    expect(defaultDocType("unregistered")).toBe("invoice");
    expect(defaultDocType(null)).toBe("invoice");
  });
});

// ─── Draft reconciliation ───────────────────────────────────────────────────

describe("reconcileDocType: a draft follows the profile's current GST status", () => {
  it("moves an INVOICE draft to TAX INVOICE once the business is Regular", () => {
    expect(reconcileDocType("invoice", "regular")).toBe("tax_invoice");
  });

  it("keeps every type that is still allowed", () => {
    expect(reconcileDocType("tax_invoice", "regular")).toBe("tax_invoice");
    expect(reconcileDocType("bill_of_supply", "regular")).toBe("bill_of_supply");
    for (const status of ["regular", "composition", "unregistered"] as const)
      expect(reconcileDocType("credit_note", status)).toBe("credit_note");
  });

  it("moves a TAX INVOICE draft back when the business is no longer Regular", () => {
    expect(reconcileDocType("tax_invoice", "unregistered")).toBe("invoice");
    expect(reconcileDocType("tax_invoice", "composition")).toBe("bill_of_supply");
  });

  it("always lands on a type the seller is allowed to pick", () => {
    for (const status of ["regular", "composition", "unregistered", null] as const)
      for (const t of ["tax_invoice", "bill_of_supply", "invoice", "credit_note"] as const)
        expect(allowedDocTypes(status)).toContain(reconcileDocType(t, status));
  });

  it("leaves Proforma invoices exactly as they are, whatever the GST status", () => {
    expect(reconcileDocType("tax_invoice", "unregistered", { proforma: true })).toBe("tax_invoice");
    expect(reconcileDocType("tax_invoice", "composition", { proforma: true })).toBe("tax_invoice");
  });

  it("an old unregistered draft becomes a TAX INVOICE with GST rows after the profile turns Regular", () => {
    const stale = doc({ doc_type: "invoice" });
    expect(model(stale).title).toBe("INVOICE");
    expect(model(stale).showGst).toBe(false);

    const fixed = doc({ doc_type: reconcileDocType(stale.doc_type, "regular") });
    expect(model(fixed).title).toBe("TAX INVOICE");
    expect(labels(fixed)).toEqual(expect.arrayContaining(["CGST 9%", "SGST 9%"]));
  });
});

// ─── Proforma Corporate and Rose ────────────────────────────────────────────

describe("Proforma Corporate is untouched", () => {
  it("keeps its own supplier block, with GSTIN, contact and email, whatever the new toggles say", () => {
    const m = model(doc({ template_id: "proforma-corporate", is_proforma: true }));
    expect(m.corporate?.supplier.gstin).toBe(REAL_GSTIN);
    expect(m.corporate?.supplier.contact).toBe(PHONE);
    expect(m.corporate?.supplier.email).toBe(EMAIL);
  });
});

describe("Rose (Soft Beauty) now prints the seller GSTIN in preview and PDF", () => {
  it("preview shows GSTIN and hides email/phone by default", () => {
    const html = renderToStaticMarkup(createElement(RosePaper, { model: model(doc()) }));
    expect(html).toContain(`GSTIN ${REAL_GSTIN}`);
    expect(html).not.toContain(EMAIL);
    expect(html).not.toContain(PHONE);
  });

  it("preview shows the contact line only when opted in", () => {
    const html = renderToStaticMarkup(
      createElement(RosePaper, { model: model(doc({ seller: seller({ show_seller_email: true, show_seller_phone: true }) })) }),
    );
    expect(html).toContain(EMAIL);
    expect(html).toContain(PHONE);
  });

  it("PDF shows the GSTIN and hides email/phone by default", async () => {
    setPdfFontBase(fileURLToPath(new URL("../../public", import.meta.url)));
    const buf = await renderToBuffer(createElement(RosePdf, { model: model(doc()), assets: {} }) as never);
    const parser = new PDFParse({ data: new Uint8Array(buf) });
    const { text } = await parser.getText();
    await parser.destroy();
    // Rose letter-spaces its title ("T A X  I N V O I C E"), so compare without whitespace.
    expect(text.replace(/\s+/g, "")).toContain("TAXINVOICE");
    expect(text).toContain(`GSTIN ${REAL_GSTIN}`);
    expect(text).not.toContain(EMAIL);
    expect(text).toContain("CGST 9%");
    expect(text).toContain("SGST 9%");
  }, 30_000);

  it("PDF still renders when the signature is off (the default), which used to throw on a missing italic face", async () => {
    setPdfFontBase(fileURLToPath(new URL("../../public", import.meta.url)));
    const m = model(doc({ show_signature: false }));
    expect(m.signature.enabled).toBe(false);
    const buf = await renderToBuffer(createElement(RosePdf, { model: m, assets: {} }) as never);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
  }, 30_000);
});
