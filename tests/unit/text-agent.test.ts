import { describe, expect, it } from "vitest";
import { describeTextPlanRequest, parseTextPlanRequest, sanitizeTextPlan } from "@/lib/voice/text-plan";
import { buildTextPlanSteps, resolveTemplateId } from "@/lib/voice/text-executor";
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
