import { describe, expect, it } from "vitest";
import { calcDocument, sellerFromProfile } from "@/lib/invoice/document";
import { buildPaperModel } from "@/lib/invoice/paper-model";
import type { InvoiceDocument, SellerSnapshot } from "@/lib/invoice/types";

const EMAIL = "hello@acme.test";
const PHONE = "9876543210";

function doc(seller: Partial<SellerSnapshot>, overrides: Partial<InvoiceDocument> = {}): InvoiceDocument {
  return {
    doc_type: "invoice",
    status: "draft",
    invoice_number: "INV/020",
    issue_date: "2026-10-08",
    due_date: null,
    place_of_supply_code: "27",
    reverse_charge: false,
    currency: "INR",
    seller: { business_name: "Acme", gst_status: "unregistered", state_code: "27", template_accent: "pine", email: EMAIL, phone: PHONE, ...seller },
    buyer: { name: "Client", state_code: "27", country: "India" },
    lines: [{ name: "Service", quantity: 1, rate_paise: 100_00, discount_paise: 0, gst_rate: 0 }],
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
    ...overrides,
  };
}

const fromContact = (d: InvoiceDocument) => buildPaperModel(d, calcDocument(d)).seller.contact;

describe("FROM header: seller email and phone are hidden unless opted in", () => {
  it("hides both when the flags are missing (existing and new businesses)", () => {
    expect(fromContact(doc({}))).toBeNull();
  });

  it("hides both when the flags are explicitly false", () => {
    expect(fromContact(doc({ show_seller_email: false, show_seller_phone: false }))).toBeNull();
  });

  it("hides both when the flags are null", () => {
    expect(fromContact(doc({ show_seller_email: null as unknown as boolean, show_seller_phone: null as unknown as boolean }))).toBeNull();
  });

  it("shows email and phone when both flags are true", () => {
    expect(fromContact(doc({ show_seller_email: true, show_seller_phone: true }))).toBe(`${EMAIL}  ·  ${PHONE}`);
  });

  it("shows only the email when only the email flag is true", () => {
    expect(fromContact(doc({ show_seller_email: true, show_seller_phone: false }))).toBe(EMAIL);
  });

  it("shows only the phone when only the phone flag is true", () => {
    expect(fromContact(doc({ show_seller_email: false, show_seller_phone: true }))).toBe(PHONE);
  });

  it("keeps the saved email and phone on the seller snapshot while hidden", () => {
    const model = buildPaperModel(doc({}), calcDocument(doc({})));
    expect(model.seller.name).toBe("Acme");
    expect(model.seller.contact).toBeNull();
  });
});

describe("Proforma Corporate is unaffected by the new seller toggles", () => {
  it("keeps its supplier contact and email even when the flags are off", () => {
    const d = doc({}, { template_id: "proforma-corporate", is_proforma: true });
    const model = buildPaperModel(d, calcDocument(d));
    expect(model.corporate?.supplier.contact).toBe(PHONE);
    expect(model.corporate?.supplier.email).toBe(EMAIL);
  });
});

describe("sellerFromProfile maps the flags to a strict boolean", () => {
  it("defaults to hidden when the profile has no value", () => {
    const s = sellerFromProfile(null);
    expect(s.show_seller_email).toBe(false);
    expect(s.show_seller_phone).toBe(false);
  });

  it("treats anything other than true as hidden", () => {
    const s = sellerFromProfile({ show_seller_email: null, show_seller_phone: undefined } as never);
    expect(s.show_seller_email).toBe(false);
    expect(s.show_seller_phone).toBe(false);
  });

  it("carries true through when opted in", () => {
    const s = sellerFromProfile({ show_seller_email: true, show_seller_phone: true } as never);
    expect(s.show_seller_email).toBe(true);
    expect(s.show_seller_phone).toBe(true);
  });
});
