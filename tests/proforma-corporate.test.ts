import { describe, expect, it } from "vitest";
import { inrWords } from "../src/lib/invoice/words";
import { extractPanFromGstin } from "../src/lib/india/gstin";
import { calculateInvoice } from "../src/lib/invoice/calc";
import { buildPaperModel } from "../src/lib/invoice/paper-model";
import type { InvoiceDocument } from "../src/lib/invoice/types";

describe("Proforma Corporate helpers", () => {
  it("converts INR paise to Indian words without hyphens", () => {
    expect(inrWords(4720000)).toBe("INR Forty Seven Thousand Two Hundred Only");
    expect(inrWords(720000)).toBe("INR Seven Thousand Two Hundred Only");
    expect(inrWords(12345000)).toBe("INR One Lakh Twenty Three Thousand Four Hundred Fifty Only");
    expect(inrWords(1000000000)).toBe("INR One Crore Only");
  });

  it("extracts PAN from a valid 15-char GSTIN", () => {
    expect(extractPanFromGstin("27AAECS7931B1ZG")).toBe("AAECS7931B");
    expect(extractPanFromGstin(" 27aaecs7931b1zg ")).toBe("AAECS7931B");
    expect(extractPanFromGstin("INVALID")).toBeNull();
    expect(extractPanFromGstin(null)).toBeNull();
  });

  it("builds PaperModel.corporate for proforma-corporate template", () => {
    const doc: InvoiceDocument = {
      doc_type: "tax_invoice",
      is_proforma: true,
      status: "draft",
      invoice_number: "PI-26-27/018",
      issue_date: "2026-11-25",
      due_date: null,
      place_of_supply_code: "27",
      reverse_charge: false,
      currency: "INR",
      reference: "26-27/018",
      reference_date: "2026-10-23",
      template_id: "proforma-corporate",
      seller: {
        business_name: "TOBC ENTERTAINMENT (OPC) PRIVATE LIMITED",
        legal_name: "TOBC ENTERTAINMENT (OPC) PRIVATE LIMITED",
        state_code: "27",
        gst_status: "regular",
        pan: "AAKCT1234F",
        bank_name: "HDFC Bank",
        bank_account_number: "50200012345678",
        bank_branch: "Andheri West",
        bank_ifsc: "HDFC0000123",
        signatory_designation: "DIRECTOR",
      },
      buyer: {
        name: "PEOPLE GROUP",
        gstin: "27AAECS7931B1ZG",
        state_code: "27",
        country: "India",
      },
      lines: [
        {
          name: "Production Service (shaadi.com)",
          sac_hsn: "999612",
          quantity: 1,
          rate_paise: 4000000,
          discount_paise: 0,
          gst_rate: 18,
        },
      ],
      tds_enabled: false,
      tds_rate: 0,
      tds_paise: 0,
      tds_label: "",
      amount_paid_paise: 0,
      round_off_enabled: false,
      show_bank: true,
      show_upi_qr: false,
      show_signature: true,
    };

    const calc = calculateInvoice({
      lines: doc.lines,
      sellerStateCode: doc.seller.state_code,
      placeOfSupplyCode: doc.place_of_supply_code,
      chargeTax: true,
      roundOff: false,
    });
    const model = buildPaperModel(doc, calc);

    expect(model.template_id).toBe("proforma-corporate");
    expect(model.corporate?.isProforma).toBe(true);
    expect(model.corporate?.title).toBe("PROFORMA INVOICE");
    expect(model.corporate?.subtitle).toBe("For payment processing only - not a Tax Invoice");
    expect(model.corporate?.billTo.pan).toBe("AAECS7931B");
    expect(model.corporate?.taxRows).toEqual([
      { label: "CGST @ 9%", value: "3,600.00" },
      { label: "SGST @ 9%", value: "3,600.00" },
    ]);
    expect(model.corporate?.totalLabel).toBe("Total Proforma Amount");
    expect(model.corporate?.totalValue).toBe("47,200.00");
    expect(model.corporate?.amountInWords).toBe("INR Forty Seven Thousand Two Hundred Only");
    expect(model.corporate?.taxInWords).toBe("INR Seven Thousand Two Hundred Only");
  });
});
