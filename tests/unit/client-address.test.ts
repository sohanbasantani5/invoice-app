import { describe, expect, it } from "vitest";
import { formatClientAddressLines } from "@/lib/address/format-client-address";
import { calcDocument } from "@/lib/invoice/document";
import { buildPaperModel } from "@/lib/invoice/paper-model";
import type { InvoiceDocument } from "@/lib/invoice/types";

describe("formatClientAddressLines", () => {
  it("prints structured city/PIN only when they are not already in Address", () => {
    expect(
      formatClientAddressLines({
        address_line1: "Shailesh CHS Ltd. Sector-19A, Nerul, Navi Mumbai-400706",
        city: "Navi Mumbai",
        pincode: "400706",
        state_code: "27",
      }),
    ).toEqual([
      "Shailesh CHS Ltd. Sector-19A, Nerul, Navi Mumbai-400706",
      "State: Maharashtra (27)",
    ]);
  });

  it("adds city and PIN when Address does not contain them", () => {
    expect(
      formatClientAddressLines({
        address_line1: "Shailesh CHS Ltd. Sector-19A, Nerul",
        city: "Navi Mumbai",
        pincode: "400706",
        state_code: "27",
      }),
    ).toEqual([
      "Shailesh CHS Ltd. Sector-19A, Nerul",
      "Navi Mumbai 400706",
      "State: Maharashtra (27)",
    ]);
  });

  it("does not repeat city or PIN when only one of them is already in Address", () => {
    expect(
      formatClientAddressLines({ address_line1: "Nerul, Navi Mumbai", city: "Navi Mumbai", pincode: "400706", state_code: "27" }),
    ).toEqual(["Nerul, Navi Mumbai", "400706", "State: Maharashtra (27)"]);

    expect(
      formatClientAddressLines({ address_line1: "Nerul, Navi Mumbai-400706", city: "Navi Mumbai", pincode: "400706", state_code: "27" }),
    ).toEqual(["Nerul, Navi Mumbai-400706", "State: Maharashtra (27)"]);
  });

  it("suppresses a City value that is really the State, including misspellings", () => {
    expect(
      formatClientAddressLines({ address_line1: "Nerul", city: "Maharashtra", pincode: "400706", state_code: "27" }),
    ).toEqual(["Nerul", "400706", "State: Maharashtra (27)"]);

    expect(
      formatClientAddressLines({ address_line1: "Nerul", city: "Maharastra", pincode: "400706", state_code: "27" }),
    ).toEqual(["Nerul", "400706", "State: Maharashtra (27)"]);
  });

  it("removes a State already present in Address instead of printing it twice", () => {
    expect(
      formatClientAddressLines({
        address_line1: "Nerul, Maharashtra",
        city: "Navi Mumbai",
        pincode: "400706",
        state_code: "27",
      }),
    ).toEqual(["Nerul", "Navi Mumbai 400706", "State: Maharashtra (27)"]);

    expect(
      formatClientAddressLines({
        address_line1: "Nerul, Maharashtra-400706",
        city: "Navi Mumbai",
        pincode: "400706",
        state_code: "27",
      }),
    ).toEqual(["Nerul 400706", "Navi Mumbai", "State: Maharashtra (27)"]);

    expect(
      formatClientAddressLines({
        address_line1: "Nerul",
        address_line2: "Maharashtra",
        city: "Navi Mumbai",
        pincode: "400706",
        state_code: "27",
      }),
    ).toEqual(["Nerul", "Navi Mumbai 400706", "State: Maharashtra (27)"]);

    expect(
      formatClientAddressLines({ address_line1: "12 MG Road, New Delhi", city: "New Delhi", pincode: "110001", state_code: "07" }),
    ).toEqual(["12 MG Road, New Delhi", "110001", "State: Delhi (07)"]);
  });

  it("deduplicates identical address lines and supports corporate-style output", () => {
    expect(
      formatClientAddressLines(
        { address_line1: "Nerul", address_line2: "Nerul", city: "Navi Mumbai", pincode: "400706", state_code: "27" },
        { includeState: false },
      ),
    ).toEqual(["Nerul", "Navi Mumbai 400706"]);
  });
});

function invoiceWithBuyer(buyer: InvoiceDocument["buyer"]): InvoiceDocument {
  return {
    doc_type: "invoice",
    status: "draft",
    invoice_number: "INV/001",
    issue_date: "2026-10-08",
    due_date: null,
    place_of_supply_code: "27",
    reverse_charge: false,
    currency: "INR",
    seller: { gst_status: "regular", state_code: "27", template_accent: "pine" },
    buyer,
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
  };
}

describe("BILL TO model address deduplication", () => {
  it("uses the shared helper for regular and Proforma Corporate models", () => {
    const doc = invoiceWithBuyer({
      name: "Shailesh CHS",
      address_line1: "Sector-19A, Nerul, Navi Mumbai-400706",
      city: "Navi Mumbai",
      pincode: "400706",
      state_code: "27",
      country: "India",
    });
    const model = buildPaperModel(doc, calcDocument(doc));

    expect(model.billTo.lines).toEqual([
      "Sector-19A, Nerul, Navi Mumbai-400706",
      "State: Maharashtra (27)",
    ]);
    expect(model.corporate?.billTo.addressLines).toEqual(["Sector-19A, Nerul, Navi Mumbai-400706"]);
    expect(model.corporate?.billTo.stateName).toBe("Maharashtra");
    expect(model.corporate?.billTo.stateCode).toBe("27");
  });
});
