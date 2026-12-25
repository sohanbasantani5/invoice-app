import { describe, expect, it } from "vitest";
import {
  businessFromLegacy,
  derivePrefix,
  legacyFromBusiness,
  monogram,
  overlayProfile,
  pickActive,
  profileScopeClause,
  splitProfileValues,
  summarize,
  type BusinessProfileRow,
} from "@/lib/profile/mapping";
import type { ProfileRow } from "@/types/database";

const legacy = {
  user_id: "11111111-1111-4111-8111-111111111111",
  business_name: "Sohan Studio",
  legal_name: "Sohan Basantani",
  email: "me@example.com",
  phone: "9999999999",
  address_line1: "1 Road",
  address_line2: null,
  city: "Mumbai",
  state_code: "27",
  pincode: "400001",
  gst_status: "unregistered",
  gstin: null,
  pan: "ABCDE1234F",
  logo_path: "u1/logo.png",
  signature_path: "u1/sig.png",
  bank_name: "HDFC",
  bank_account_name: "Sohan",
  bank_account_number: "123",
  bank_ifsc: "HDFC0000123",
  bank_branch: "Andheri",
  signatory_designation: "Owner",
  upi_id: "sohan@upi",
  invoice_prefix: "INV",
  default_due_days: 7,
  default_notes: "Thanks",
  default_terms: null,
  round_off_default: true,
  template_accent: "pine",
  show_logo: true,
  email_subject_template: "Invoice {number}",
  email_body_template: null,
  email_body_fallback_template: null,
  default_template_id: "default",
  onboarding_completed: true,
  created_at: "2026-01-01",
  updated_at: "2026-01-01",
} as ProfileRow;

function bp(over: Partial<BusinessProfileRow> = {}): BusinessProfileRow {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    user_id: legacy.user_id,
    profile_label: "TOBC",
    business_name: "TOBC Entertainment (OPC) Pvt Ltd",
    legal_name: "TOBC Entertainment (OPC) Pvt Ltd",
    gst_status: "regular",
    gstin: "27AAECS7931B1ZG",
    pan: "AAECS7931B",
    address_line1: null,
    address_line2: null,
    city: null,
    state: "Maharashtra",
    state_code: "27",
    pincode: null,
    phone: null,
    email: null,
    bank_name: null,
    account_name: null,
    account_number: null,
    ifsc: null,
    bank_branch: null,
    upi_id: null,
    logo_url: null,
    signature_url: null,
    signatory_designation: "Director",
    default_template_id: "proforma-corporate",
    invoice_prefix: "TOBC",
    next_invoice_number: 1,
    default_due_days: 15,
    default_notes: null,
    default_terms: null,
    round_off_default: false,
    template_accent: "navy",
    show_logo: true,
    is_default: false,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...over,
  };
}

describe("business profile mapping", () => {
  it("copies the legacy settings into a default profile", () => {
    const b = businessFromLegacy(legacy);
    expect(b.business_name).toBe("Sohan Studio");
    expect(b.profile_label).toBe("Sohan Studio");
    expect(b.account_number).toBe("123");
    expect(b.ifsc).toBe("HDFC0000123");
    expect(b.logo_url).toBe("u1/logo.png");
    expect(b.signature_url).toBe("u1/sig.png");
    expect(b.state).toBe("Maharashtra");
    expect(businessFromLegacy(null).business_name).toBe("My business");
  });

  it("overlays the active profile on the legacy row, isolating branding and bank details", () => {
    const p = overlayProfile(legacy, bp());
    expect(p.business_name).toBe("TOBC Entertainment (OPC) Pvt Ltd");
    expect(p.gstin).toBe("27AAECS7931B1ZG");
    expect(p.logo_path).toBeNull(); // not the other profile's logo
    expect(p.signature_path).toBeNull();
    expect(p.bank_account_number).toBeNull();
    expect(p.invoice_prefix).toBe("TOBC");
    expect(p.default_template_id).toBe("proforma-corporate");
    expect(p.default_due_days).toBe(15);
    // User-level settings stay.
    expect(p.email_subject_template).toBe("Invoice {number}");
    expect(p.onboarding_completed).toBe(true);
  });

  it("splits a settings save into business columns and user-level fields", () => {
    const { business, user } = splitProfileValues({
      bank_account_number: "999",
      bank_ifsc: "ICIC0000001",
      signature_path: "u1/sig2.png",
      state_code: "29",
      business_name: "  ",
      email_subject_template: "Hi",
      onboarding_completed: true,
    });
    expect(business).toEqual({ account_number: "999", ifsc: "ICIC0000001", signature_url: "u1/sig2.png", state_code: "29", state: "Karnataka" });
    expect(user).toEqual({ email_subject_template: "Hi", onboarding_completed: true });
    expect(legacyFromBusiness(business)).toEqual({
      bank_account_number: "999",
      bank_ifsc: "ICIC0000001",
      signature_path: "u1/sig2.png",
      state_code: "29",
    });
  });

  it("picks the cookie profile only when it is the user's, else the default, else the oldest", () => {
    const a = bp({ id: "a", is_default: true, created_at: "2026-02-01" });
    const b = bp({ id: "b", is_default: false, created_at: "2026-01-01" });
    expect(pickActive([a, b], "b")?.id).toBe("b");
    expect(pickActive([a, b], "someone-elses")?.id).toBe("a");
    expect(pickActive([a, b], null)?.id).toBe("a");
    expect(pickActive([bp({ id: "x", is_default: false, created_at: "2026-03-01" }), b], null)?.id).toBe("b");
    expect(pickActive([], "b")).toBeNull();
  });

  it("derives a short, unique invoice prefix for a new profile", () => {
    expect(derivePrefix("TOBC Entertainment", ["INV"])).toBe("TE");
    expect(derivePrefix("Agency", ["INV"])).toBe("AGENCY");
    expect(derivePrefix("Agency", ["AGENCY"])).toBe("AGENCY2");
    expect(derivePrefix("Personal Freelance", ["PF", "PF2"])).toBe("PF3");
    expect(derivePrefix("!!", [])).toBe("INV");
    expect(derivePrefix("Some Very Long Business Name Here", []).length).toBeLessThanOrEqual(8);
  });

  it("makes a two-letter monogram and a switcher summary", () => {
    expect(monogram("TOBC Entertainment")).toBe("TE");
    expect(monogram("studio")).toBe("ST");
    expect(monogram("")).toBe("?");
    expect(summarize(bp(), "/api/branding?url=x")).toEqual({
      id: "22222222-2222-4222-8222-222222222222",
      label: "TOBC",
      businessName: "TOBC Entertainment (OPC) Pvt Ltd",
      gstin: "27AAECS7931B1ZG",
      gstStatus: "regular",
      isDefault: false,
      logoUrl: "/api/branding?url=x",
      defaultTemplateId: "proforma-corporate",
      invoicePrefix: "TOBC",
      ownerUserId: legacy.user_id,
      ownerEmail: null,
    });
  });

  it("scopes queries to the profile; the default profile also sees pre-profile rows", () => {
    const params: unknown[] = ["user"];
    expect(profileScopeClause({ id: "p1", includeNull: false }, params)).toBe("profile_id = $2");
    expect(params).toEqual(["user", "p1"]);
    const p2: unknown[] = [];
    expect(profileScopeClause({ id: "p0", includeNull: true }, p2)).toBe("(profile_id = $1 OR profile_id IS NULL)");
    const p3: unknown[] = [];
    expect(profileScopeClause({ id: "p1", includeNull: false }, p3, "payments")).toBe("invoice_id IN (SELECT id FROM public.invoices WHERE profile_id = $1)");
    expect(profileScopeClause({ id: "p0", includeNull: true }, [], "invoice_items")).toBe(
      "invoice_id IN (SELECT id FROM public.invoices WHERE (profile_id = $1 OR profile_id IS NULL))",
    );
  });
});
