import { describe, expect, it } from "vitest";
import { describeTextPlanRequest, parseTextPlanRequest, sanitizeTextPlan } from "@/lib/voice/text-plan";
import { buildTextPlanSteps, resolveTemplateId } from "@/lib/voice/text-executor";
import { buildTextSuggestions, GENERIC_STARTERS } from "@/lib/voice/text-suggestions";
import { configuredAttempts } from "@/lib/voice/providers";

describe("text-plan request & blueprint sanitizer", () => {
  it("parses valid requests and rejects blank prompts", () => {
    expect(parseTextPlanRequest({ prompt: "   " })).toBeNull();
    expect(parseTextPlanRequest(null)).toBeNull();

    const req = parseTextPlanRequest({
      prompt: "  Create a new invoice for Pragya, 2 projects, total 1 lakh, 15 days due  ",
      currentPath: "/dashboard",
      savedClients: ["Pragya", "", "  Acme  "],
      savedTemplates: ["Classic", "Proforma Corporate"],
    });
    expect(req).toEqual({
      prompt: "Create a new invoice for Pragya, 2 projects, total 1 lakh, 15 days due",
      currentPath: "/dashboard",
      savedClients: ["Pragya", "Acme"],
      savedTemplates: ["Classic", "Proforma Corporate"],
    });

    const described = describeTextPlanRequest(req!);
    expect(described).toContain("Current page: /dashboard");
    expect(described).toContain("Saved clients: Pragya, Acme");
    expect(described).toContain("Saved templates: Classic, Proforma Corporate");
    expect(described).toContain("Instruction: Create a new invoice for Pragya");
  });

  it("normalizes LLM JSON safely and clamps dueDays / items", () => {
    const plan = sanitizeTextPlan({
      intent: "create_invoice",
      clientName: "  Pragya  ",
      dueDays: 15.4,
      template: "Classic",
      proforma: false,
      items: [{ description: "Project", qty: "2", unit: "PROJECT", rate: "50,000" }],
      notes: "   ",
      roundOff: "yes",
      showEmail: true,
    });
    expect(plan).toEqual({
      intent: "create_invoice",
      clientName: "Pragya",
      dueDays: 15,
      template: "Classic",
      proforma: false,
      items: [{ description: "Project", qty: 2, unit: "project", rate: 50000 }],
      notes: null,
      roundOff: null,
      showEmail: true,
    });

    expect(sanitizeTextPlan({ dueDays: 999 }).dueDays).toBe(365);
    expect(sanitizeTextPlan({ dueDays: -10 }).dueDays).toBe(0);
    expect(sanitizeTextPlan({ intent: "unknown" }).intent).toBe("create_invoice");
  });

  it("builds ordered steps and skips navigation when already on /invoices/new", () => {
    const plan = sanitizeTextPlan({
      intent: "create_invoice",
      clientName: "Pragya",
      dueDays: 15,
      template: "Classic",
      proforma: false,
      items: [{ description: "Project", qty: 2, unit: "project", rate: 50000 }],
      notes: "Thanks",
      roundOff: true,
      showEmail: true,
    });

    const fromDash = buildTextPlanSteps(plan, "/dashboard");
    expect(fromDash.map((s) => s.kind)).toEqual(["navigate", "client", "proforma", "template", "due", "item", "notes", "roundOff", "showEmail"]);

    const onNew = buildTextPlanSteps(plan, "/invoices/new");
    expect(onNew.map((s) => s.kind)).not.toContain("navigate");
    expect(onNew[0].kind).toBe("client");
  });

  it("resolves template names to registry IDs", () => {
    expect(resolveTemplateId("Classic")).toBe("default");
    expect(resolveTemplateId("Proforma Corporate")).toBe("proforma-corporate");
    expect(resolveTemplateId("nonexistent-xyz")).toBeNull();
  });

  it("configuredAttempts accepts a custom system prompt for reuse", () => {
    const attempts = configuredAttempts({ GROQ_API_KEY: "test-key" }, "CUSTOM_SYSTEM_PROMPT");
    expect(attempts.length).toBe(2);
    expect(attempts[0].provider).toBe("groq");
  });
});

describe("buildTextSuggestions (3 / 2 / 1 / 0 client fallback)", () => {
  it("returns 3 generic starters when user has 0 clients", () => {
    expect(buildTextSuggestions([], [])).toEqual(GENERIC_STARTERS);
  });

  it("returns 1 real client chip + 2 generic starters when user has 1 client", () => {
    const res = buildTextSuggestions(
      [{ id: "c1", name: "Acme Media" }],
      [{ id: "i1", client_id: "c1", issue_date: "2026-12-01", total_paise: 400000 }],
      { i1: [{ name: "Podcast edit", rate_paise: 400000 }] },
    );
    expect(res).toHaveLength(3);
    expect(res[0]).toEqual({
      label: "Acme Media · Podcast edit · ₹4,000",
      prompt: "Create a new invoice for Acme Media, Podcast edit, ₹4,000",
    });
    expect(res.slice(1)).toEqual(GENERIC_STARTERS.slice(0, 2));
  });

  it("returns 2 real client chips + 1 generic starter when user has 2 clients", () => {
    const res = buildTextSuggestions(
      [
        { id: "c1", name: "Alpha Co" },
        { id: "c2", name: "Beta Studio" },
      ],
      [
        { id: "i1", client_id: "c1", issue_date: "2026-11-01", total_paise: 250000 },
        { id: "i2", client_id: "c2", issue_date: "2026-12-01", total_paise: 450000 },
        { id: "i3", client_id: "c2", issue_date: "2026-12-10", total_paise: 450000 },
      ],
    );
    expect(res).toHaveLength(3);
    // Beta Studio has 2 invoices vs Alpha Co's 1.
    expect(res[0].label).toBe("Beta Studio · ₹4,500");
    expect(res[1].label).toBe("Alpha Co · ₹2,500");
    expect(res[2]).toEqual(GENERIC_STARTERS[0]);
  });

  it("returns top 3 clients sorted by invoice count then latest issue_date", () => {
    const res = buildTextSuggestions(
      [
        { id: "c1", name: "One Old" },
        { id: "c2", name: "One New" },
        { id: "c3", name: "Three Inv" },
        { id: "c4", name: "Two Inv" },
      ],
      [
        { id: "i1", client_id: "c1", issue_date: "2026-01-01", total_paise: 100000 },
        { id: "i2", client_id: "c2", issue_date: "2026-12-20", total_paise: 200000 },
        { id: "i3", client_id: "c3", issue_date: "2026-05-01", total_paise: 300000 },
        { id: "i4", client_id: "c3", issue_date: "2026-06-01", total_paise: 300000 },
        { id: "i5", client_id: "c3", issue_date: "2026-07-01", total_paise: 300000 },
        { id: "i6", client_id: "c4", issue_date: "2026-08-01", total_paise: 400000 },
        { id: "i7", client_id: "c4", issue_date: "2026-09-01", total_paise: 400000 },
      ],
    );
    expect(res.map((r) => r.label)).toEqual(["Three Inv · ₹3,000", "Two Inv · ₹4,000", "One New · ₹2,000"]);
  });
});
