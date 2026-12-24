import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { calcDocument, rowToDocument } from "@/lib/invoice/document";
import { buildPaperModel } from "@/lib/invoice/paper-model";
import type { InvoiceDocument } from "@/lib/invoice/types";
import type { InvoiceRow } from "@/types/database";

function doc(overrides: Partial<InvoiceDocument> = {}): InvoiceDocument {
  return {
    doc_type: "invoice",
    status: "draft",
    invoice_number: "INV/010",
    issue_date: "2026-10-08",
    due_date: null,
    place_of_supply_code: "27",
    reverse_charge: false,
    currency: "INR",
    seller: { gst_status: "regular", state_code: "27", template_accent: "pine" },
    buyer: { name: "Acme", address_line1: "Nerul", city: "Navi Mumbai", pincode: "400706", state_code: "27", country: "India", email: "accounts@acme.test" },
    lines: [{ name: "Service", quantity: 1, rate_paise: 100_00, discount_paise: 0, gst_rate: 18 }],
    round_off_enabled: false,
    tds_enabled: false,
    tds_rate: 10,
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

const billToLines = (d: InvoiceDocument) => buildPaperModel(d, calcDocument(d)).billTo.lines;

describe("Show email on invoice (opt-in, default off)", () => {
  it("omits the client email when the toggle is missing (existing invoices)", () => {
    expect(billToLines(doc())).not.toContain("accounts@acme.test");
  });

  it("omits the client email when the toggle is explicitly off", () => {
    expect(billToLines(doc({ show_client_email: false }))).not.toContain("accounts@acme.test");
  });

  it("prints the client email under BILL TO when the toggle is on", () => {
    const lines = billToLines(doc({ show_client_email: true }));
    expect(lines[lines.length - 1]).toBe("accounts@acme.test");
  });

  it("prints nothing extra when the toggle is on but the client has no email", () => {
    const lines = billToLines(doc({ show_client_email: true, buyer: { name: "Acme", state_code: "27" } }));
    expect(lines.some((l) => l.includes("@"))).toBe(false);
  });

  it("leaves Proforma Corporate BILL TO unchanged by the email toggle", () => {
    const d = doc({ show_client_email: true, template_id: "proforma-corporate", is_proforma: true });
    const model = buildPaperModel(d, calcDocument(d));
    expect(model.corporate?.billTo.addressLines.join(" ")).not.toContain("accounts@acme.test");
  });
});

describe("Saved rows and new invoices", () => {
  const base = { id: "11111111-1111-1111-1111-111111111111", doc_type: "invoice", status: "draft", invoice_number: "INV/011", issue_date: "2026-10-08", due_date: null, place_of_supply_code: "27", reverse_charge: false, currency: "INR", reference: null, reference_date: null, seller: {}, buyer: { name: "Acme" }, ship_to: null, round_off_enabled: false, tds_enabled: false, tds_rate: 0, tds_label: "TDS", tds_paise: 0, amount_paid_paise: 0, notes: null, terms: null, show_bank: false, show_upi_qr: false, show_signature: false, template_id: "default" };

  it("defaults both toggles to off when a saved row has no value", () => {
    const d = rowToDocument(base as unknown as InvoiceRow, []);
    expect(d.show_client_email).toBe(false);
    expect(d.send_reminders).toBe(false);
  });

  it("keeps the saved values when they are on", () => {
    const d = rowToDocument({ ...base, show_client_email: true, send_reminders: true } as unknown as InvoiceRow, []);
    expect(d.show_client_email).toBe(true);
    expect(d.send_reminders).toBe(true);
  });
});

describe("Overdue reminders are opt-in per invoice", () => {
  it("the cron sending query and its missing-email diagnostic both require send_reminders = true", () => {
    const source = readFileSync(resolve(process.cwd(), "src/app/api/cron/overdue-reminders/route.ts"), "utf8");
    const occurrences = source.split("i.send_reminders = true").length - 1;
    expect(occurrences).toBe(2);
  });
});
