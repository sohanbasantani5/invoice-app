import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { fileURLToPath } from "node:url";
import { renderToBuffer } from "@react-pdf/renderer";
import { PDFParse } from "pdf-parse";
import { ProformaCorporatePdf } from "@/components/invoice/templates/proforma_corporate-pdf";
import { setPdfFontBase } from "@/components/invoice/templates/pdf-parts";
import { calcDocument, documentToForm, formToDocument, rowToDocument } from "@/lib/invoice/document";
import { buildPaperModel } from "@/lib/invoice/paper-model";
import { applySellerOverride, normalizeSellerOverride } from "@/lib/invoice/seller-override";
import { imageToDataUri, resolveBrandingAssets, underlyingBlobUrl } from "@/lib/pdf/images";
import type { SellerSnapshot } from "@/lib/invoice/types";
import type { InvoiceItemRow, InvoiceRow } from "@/types/database";

const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const BLOB = "https://abc123.private.blob.vercel-storage.com/branding/u1/signature.png";

const profileSeller: SellerSnapshot = {
  business_name: "Profile Co",
  legal_name: "Profile Co Pvt Ltd",
  state_code: "27",
  gst_status: "regular",
  bank_name: "HDFC Bank",
  bank_account_number: "50200012345678",
  bank_ifsc: "HDFC0000123",
  signatory_designation: "OWNER",
  signature_path: "u1/signature.png",
};

const override = {
  business_name: "For TOBC ENTERTAINMENT (OPC) PRIVATE LIMITED",
  company_stamp: "TOBC STAMP NAME",
  show_stamp_name: true,
  signatory_designation: "Director",
  pi_number: "PI-26-27/018",
  proforma_invoice_no: "28",
};

function savedRow(): InvoiceRow {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    doc_type: "tax_invoice",
    status: "draft",
    invoice_number: "INV/2026-27/0028",
    issue_date: "2026-11-25",
    due_date: null,
    place_of_supply_code: "27",
    reverse_charge: false,
    currency: "INR",
    reference: "26-27/018",
    reference_date: "2026-10-23",
    is_proforma: true,
    template_id: "proforma-corporate",
    // What saveInvoice stores: the raw profile snapshot plus the normalized override.
    seller: { ...profileSeller, seller_override: normalizeSellerOverride(override) },
    buyer: { name: "PEOPLE GROUP", gstin: "27AAECS7931B1ZG", state_code: "27", country: "India" },
    ship_to: null,
    round_off_enabled: false,
    tds_enabled: false,
    tds_rate: 0,
    tds_label: "TDS",
    tds_paise: 0,
    amount_paid_paise: 0,
    notes: null,
    terms: null,
    show_bank: true,
    show_upi_qr: false,
    show_signature: true,
  } as unknown as InvoiceRow;
}

const items = [
  { position: 0, name: "Production Service", description: null, sac_hsn: "999612", unit: "nos", quantity: 1, rate_paise: 4000000, discount_paise: 0, gst_rate: 18 },
] as unknown as InvoiceItemRow[];

describe("seller overrides survive save → DB → load", () => {
  it("applies overrides only on the proforma-corporate template", () => {
    expect(applySellerOverride(profileSeller, override, "default")).toBe(profileSeller);
    const merged = applySellerOverride(profileSeller, override, "proforma-corporate");
    expect(merged.business_name).toBe("TOBC ENTERTAINMENT (OPC) PRIVATE LIMITED");
    expect(merged.legal_name).toBe("TOBC ENTERTAINMENT (OPC) PRIVATE LIMITED");
    expect(merged.company_stamp).toBe("TOBC STAMP NAME");
    expect(merged.show_stamp_name).toBe(true);
    expect(merged.signatory_designation).toBe("Director");
    expect(merged.pi_number).toBe("PI-26-27/018");
    expect(merged.proforma_invoice_no).toBe("28");
  });

  it("normalizes blanks to null and keeps the toggle as a boolean", () => {
    expect(normalizeSellerOverride(undefined)).toBeNull();
    expect(normalizeSellerOverride({ business_name: "  ", pi_number: " PI-1 " })).toEqual({
      business_name: null,
      company_stamp: null,
      show_stamp_name: false,
      signatory_designation: null,
      pi_number: "PI-1",
      proforma_invoice_no: null,
    });
  });

  it("reopening a saved row restores template, proforma flag, reference date and every override field", () => {
    const doc = rowToDocument(savedRow(), items);
    expect(doc.template_id).toBe("proforma-corporate");
    expect(doc.is_proforma).toBe(true);
    expect(doc.reference_date).toBe("2026-10-23");
    const form = documentToForm(doc, null);
    expect(form.template_id).toBe("proforma-corporate");
    expect(form.is_proforma).toBe(true);
    expect(form.reference_date).toBe("2026-10-23");
    expect(form.seller_override).toEqual({
      business_name: "For TOBC ENTERTAINMENT (OPC) PRIVATE LIMITED",
      company_stamp: "TOBC STAMP NAME",
      show_stamp_name: true,
      signatory_designation: "Director",
      pi_number: "PI-26-27/018",
      proforma_invoice_no: "28",
    });
  });

  it("the saved view and the editor build the same corporate model", () => {
    const fromRow = rowToDocument(savedRow(), items);
    const form = documentToForm(fromRow, null);
    const fromEditor = formToDocument(form, applySellerOverride(profileSeller, form.seller_override, form.template_id));
    const a = buildPaperModel(fromRow, calcDocument(fromRow)).corporate;
    const b = buildPaperModel(fromEditor, calcDocument(fromEditor)).corporate;
    expect(a).toEqual(b);
    expect(a?.showStampName).toBe(true);
    expect(a?.stampName).toBe("TOBC STAMP NAME");
    expect(a?.signatoryDesignation).toBe("Director");
    expect(a?.details).toEqual(
      expect.arrayContaining([
        { label: "Reference Date:", value: expect.any(String) },
        { label: "PI No.:", value: "PI-26-27/018" },
        { label: "Invoice No.:", value: "28" },
      ]),
    );
  });
});

describe("server-side branding images", () => {
  it("extracts the blob URL from /api/branding links and rejects other hosts", () => {
    expect(underlyingBlobUrl(`/api/branding?url=${encodeURIComponent(BLOB)}`)?.toString()).toBe(BLOB);
    expect(underlyingBlobUrl(`https://app.example.com/api/branding?url=${encodeURIComponent(BLOB)}`)?.toString()).toBe(BLOB);
    expect(underlyingBlobUrl(BLOB)?.toString()).toBe(BLOB);
    expect(underlyingBlobUrl("/api/branding?url=https%3A%2F%2Fevil.example.com%2Fx.png")).toBeNull();
    expect(underlyingBlobUrl("u1/signature.png")).toBeNull();
  });

  it("fetches the blob with the bearer token and returns a data URI", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "tok_123");
    const fetcher = vi.fn(async () => new Response(Buffer.from(PNG_1PX, "base64"), { headers: { "content-type": "image/png" } }));
    const out = await imageToDataUri(`/api/branding?url=${encodeURIComponent(BLOB)}`, fetcher);
    expect(out).toBe(`data:image/png;base64,${PNG_1PX}`);
    expect(fetcher).toHaveBeenCalledWith(BLOB, expect.objectContaining({ headers: { Authorization: "Bearer tok_123" } }));
    vi.unstubAllEnvs();
  });

  it("returns null instead of throwing when the image can't be loaded", async () => {
    expect(await imageToDataUri(BLOB, async () => new Response("no", { status: 403 }))).toBeNull();
    expect(await imageToDataUri(BLOB, async () => { throw new Error("network down"); })).toBeNull();
    expect(await imageToDataUri(BLOB, async () => new Response("<html>", { headers: { "content-type": "text/html" } }))).toBeNull();
    expect(await imageToDataUri(null)).toBeNull();
    const assets = await resolveBrandingAssets({ logoUrl: null, signatureUrl: BLOB }, async () => { throw new Error("x"); });
    expect(assets).toEqual({ logoUrl: null, signatureUrl: BLOB });
  });
});

describe("Proforma Corporate PDF", () => {
  async function render(signatureUrl: string | null, showSignature = true) {
    setPdfFontBase(fileURLToPath(new URL("../../public", import.meta.url)));
    const row = { ...savedRow(), show_signature: showSignature } as InvoiceRow;
    const doc = rowToDocument(row, items);
    const model = buildPaperModel(doc, calcDocument(doc));
    const buf = await renderToBuffer(createElement(ProformaCorporatePdf, { model, assets: { signatureUrl } }) as never);
    const parser = new PDFParse({ data: new Uint8Array(buf) });
    const { text } = await parser.getText();
    await parser.destroy();
    return { buf, text };
  }

  it("renders every saved proforma field with an inline signature", async () => {
    const { buf, text } = await render(`data:image/png;base64,${PNG_1PX}`);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
    expect(text).toContain("PROFORMA INVOICE");
    expect(text).toContain("PI-26-27/018");
    expect(text).toContain("Reference Date:");
    expect(text).toContain("TOBC STAMP NAME");
    expect(text).toContain("DIRECTOR");
    expect(text).toContain("For TOBC ENTERTAINMENT (OPC) PRIVATE LIMITED");
  }, 30_000);

  it("still renders when the signature is missing", async () => {
    const { buf } = await render(null, false);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
  }, 30_000);
});
