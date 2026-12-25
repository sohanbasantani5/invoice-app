import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { summarize, visibleGstin, type BusinessProfileRow } from "@/lib/profile/mapping";
import { clearGstinWhenUnregistered } from "@/lib/validation/profile";

const GSTIN = "27AAECS7931B1ZG";

function profile(over: Partial<BusinessProfileRow>): BusinessProfileRow {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    user_id: "11111111-1111-4111-8111-111111111111",
    profile_label: "Acme",
    business_name: "Acme Studios",
    gst_status: "regular",
    gstin: GSTIN,
    is_default: true,
    default_template_id: "default",
    invoice_prefix: "INV",
    ...over,
  } as unknown as BusinessProfileRow;
}

describe("visibleGstin: a stale GSTIN is never shown for a non-registered business", () => {
  it("hides a stored GSTIN when the status is Not registered", () => {
    expect(visibleGstin("unregistered", GSTIN)).toBeNull();
  });

  it("hides it for Not registered even with stray spaces and lower case", () => {
    expect(visibleGstin("unregistered", "  27aaecs7931b1zg  ")).toBeNull();
  });

  it("shows a valid GSTIN for a Regular business", () => {
    expect(visibleGstin("regular", GSTIN)).toBe(GSTIN);
  });

  it("shows it for Composition too, since a Composition business still has a GSTIN", () => {
    expect(visibleGstin("composition", GSTIN)).toBe(GSTIN);
  });

  it("returns nothing for an empty or whitespace-only GSTIN, even when Regular", () => {
    expect(visibleGstin("regular", "")).toBeNull();
    expect(visibleGstin("regular", "   ")).toBeNull();
    expect(visibleGstin("regular", null)).toBeNull();
  });
});

describe("the switcher receives the status with the GSTIN", () => {
  it("a Not registered profile with a stale GSTIN summarises to a hidden GSTIN", () => {
    const s = summarize(profile({ gst_status: "unregistered", gstin: GSTIN }));
    expect(s.gstStatus).toBe("unregistered");
    expect(s.gstin).toBeNull();
    expect(visibleGstin(s.gstStatus, s.gstin)).toBeNull();
  });

  it("a Regular profile keeps its GSTIN in the summary", () => {
    const s = summarize(profile({ gst_status: "regular", gstin: GSTIN }));
    expect(s.gstStatus).toBe("regular");
    expect(visibleGstin(s.gstStatus, s.gstin)).toBe(GSTIN);
  });
});

describe("saving Not registered clears the stored GSTIN", () => {
  it("clears gstin when gst_status is unregistered", () => {
    expect(clearGstinWhenUnregistered({ gst_status: "unregistered", gstin: GSTIN })).toEqual({ gst_status: "unregistered", gstin: null });
  });

  it("keeps gstin for Regular and Composition", () => {
    expect(clearGstinWhenUnregistered({ gst_status: "regular", gstin: GSTIN }).gstin).toBe(GSTIN);
    expect(clearGstinWhenUnregistered({ gst_status: "composition", gstin: GSTIN }).gstin).toBe(GSTIN);
  });

  it("leaves a save that does not touch GST status alone", () => {
    const v = { city: "Mumbai", pan: "AAECS7931B" };
    expect(clearGstinWhenUnregistered(v)).toEqual(v);
  });

  it("does not mutate the input", () => {
    const v = { gst_status: "unregistered" as const, gstin: GSTIN };
    clearGstinWhenUnregistered(v);
    expect(v.gstin).toBe(GSTIN);
  });
});

describe("every subtitle goes through the same check", () => {
  const src = readFileSync(resolve(process.cwd(), "src/components/shell/profile-switcher.tsx"), "utf8");

  it("the switcher never prints p.gstin directly", () => {
    expect(src).not.toMatch(/`GSTIN \$\{p\.gstin\}`/);
    expect(src).toContain("visibleGstin(p.gstStatus, p.gstin)");
  });

  it("the collapsed trigger and the open list both use subtitle()", () => {
    expect((src.match(/subtitle\(/g) ?? []).length).toBeGreaterThanOrEqual(4); // definition + 3 call sites
  });
});
