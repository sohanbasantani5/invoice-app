import { describe, expect, it } from "vitest";
import { savedViewDocument } from "@/lib/invoice/document";
import { buildPaperModel } from "@/lib/invoice/paper-model";
import { calcDocument } from "@/lib/invoice/document";
import type { SellerSnapshot } from "@/lib/invoice/types";
import type { InvoiceItemRow, InvoiceRow, ProfileRow } from "@/types/database";

const ID = "11111111-1111-4111-8111-111111111111";

// The business's current profile name, which a Proforma's per-invoice override should replace.
const profile = {
  business_name: "Profile Co",
  legal_name: "Profile Co Pvt Ltd",
  state_code: "27",
  gst_status: "regular",
  gstin: "27AAECS7931B1ZG",
  address_line1: "1 Road",
  city: "Mumbai",
  pincode: "400001",
  template_accent: "pine",
} as unknown as ProfileRow;

const override = {
  business_name: "For TOBC ENTERTAINMENT (OPC) PRIVATE LIMITED",
  company_stamp: "TOBC STAMP NAME",
  show_stamp_name: true,
  signatory_designation: "Director",
  pi_number: "PI-26-27/018",
  proforma_invoice_no: "PI-26-27/018",
};

function row(over: Omit<Partial<InvoiceRow>, "seller"> & { seller?: Partial<SellerSnapshot> }): InvoiceRow {
  const { seller, ...rest } = over;
  return {
    id: ID,
    doc_type: "tax_invoice",
    status: "sent",
    invoice_number: "PI-26-27/018",
    issue_date: "2026-10-08",
    due_date: null,
    place_of_supply_code: "27",
    reverse_charge: false,
    currency: "INR",
    reference: null,
    reference_date: null,
    is_proforma: true,
    seller: {
      business_name: "Old Snapshot Co",
      gst_status: "regular",
      state_code: "27",
      template_accent: "pine",
      ...(seller ?? {}),
    },
    buyer: { name: "People Group", state_code: "27", country: "India" },
    ship_to: null,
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
    template_id: "proforma-corporate",
    ...rest,
  } as unknown as InvoiceRow;
}

const items = [{ position: 0, name: "Podcast edit", quantity: 1, rate_paise: 100_000, discount_paise: 0, gst_rate: 18 }] as unknown as InvoiceItemRow[];

describe("saved views keep the Proforma per-invoice seller override", () => {
  it("a sent Proforma prints the override name, not the stored snapshot name", () => {
    const r = row({ status: "sent", seller: { business_name: "Old Snapshot Co", seller_override: override } });
    const doc = savedViewDocument(r, items, profile);
    expect(doc.seller.business_name).toBe("TOBC ENTERTAINMENT (OPC) PRIVATE LIMITED");
    expect(doc.seller.company_stamp).toBe("TOBC STAMP NAME");
    expect(doc.seller.show_stamp_name).toBe(true);
    expect(doc.seller.signatory_designation).toBe("Director");

    const model = buildPaperModel(doc, calcDocument(doc));
    expect(model.corporate?.supplier.name).toBe("TOBC ENTERTAINMENT (OPC) PRIVATE LIMITED");
    expect(model.corporate?.stampName).toBe("TOBC STAMP NAME");
  });

  it("a draft Proforma keeps its own override instead of losing it to the profile seller", () => {
    const r = row({ status: "draft", seller: { business_name: "Old Snapshot Co", seller_override: override } });
    const doc = savedViewDocument(r, items, profile);
    expect(doc.seller.business_name).toBe("TOBC ENTERTAINMENT (OPC) PRIVATE LIMITED");
    const model = buildPaperModel(doc, calcDocument(doc));
    expect(model.corporate?.supplier.name).toBe("TOBC ENTERTAINMENT (OPC) PRIVATE LIMITED");
  });

  it("a draft still follows the current profile for everything the override does not set", () => {
    const r = row({ status: "draft", seller: { business_name: "Old Snapshot Co", seller_override: override } });
    const doc = savedViewDocument(r, items, profile);
    expect(doc.seller.gstin).toBe("27AAECS7931B1ZG");
    expect(doc.seller.address_line1).toBe("1 Road");
  });

  it("without an override, the snapshot name is kept (no override is invented)", () => {
    const r = row({ status: "sent", seller: { business_name: "Old Snapshot Co", seller_override: null } });
    expect(savedViewDocument(r, items, profile).seller.business_name).toBe("Old Snapshot Co");
  });

  it("the override only applies to the Proforma template, not a standard invoice", () => {
    const r = row({ status: "sent", template_id: "default", is_proforma: false, seller: { business_name: "Old Snapshot Co", seller_override: override } });
    expect(savedViewDocument(r, items, profile).seller.business_name).toBe("Old Snapshot Co");
  });
});
