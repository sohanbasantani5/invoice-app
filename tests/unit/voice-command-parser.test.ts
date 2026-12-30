import { describe, expect, it } from "vitest";
import { parseCommand, parseNumber } from "@/lib/voice/command-parser";

describe("voice command parser", () => {
  it("dashboard mein jao -> navigate", () => {
    expect(parseCommand("dashboard mein jao")).toEqual([{ type: "navigate", path: "/dashboard" }]);
  });

  it("items mein likh do chawal, roti, daal -> add three items", () => {
    expect(parseCommand("items mein likh do chawal, roti, daal")).toEqual([{ type: "add_items", names: ["Chawal", "Roti", "Daal"] }]);
  });

  it("add item podcast edit -> one multi-word item", () => {
    expect(parseCommand("add item podcast edit")).toEqual([{ type: "add_items", names: ["Podcast Edit"] }]);
  });

  it("splits item lists on aur without treating it as a new command", () => {
    expect(parseCommand("add items chawal aur roti")).toEqual([{ type: "add_items", names: ["Chawal", "Roti"] }]);
  });

  it("rate mein likho 2000 -> set_rate", () => {
    expect(parseCommand("rate mein likho 2000")).toEqual([{ type: "set_rate", rate: 2000 }]);
  });

  it("chained: save kar do aur download pe click kar do", () => {
    expect(parseCommand("abhi isko save kar do aur download pe click kar do")).toEqual([{ type: "save" }, { type: "download" }]);
  });

  it("rate 50 hazaar -> 50000", () => {
    expect(parseCommand("rate 50 hazaar")).toEqual([{ type: "set_rate", rate: 50000 }]);
  });

  it("new invoice -> /invoices/new", () => {
    expect(parseCommand("new invoice")).toEqual([{ type: "navigate", path: "/invoices/new" }]);
    expect(parseCommand("naya bill")).toEqual([{ type: "navigate", path: "/invoices/new" }]);
    expect(parseCommand("create invoice")).toEqual([{ type: "navigate", path: "/invoices/new" }]);
  });

  it("navigation targets", () => {
    expect(parseCommand("home")).toEqual([{ type: "navigate", path: "/dashboard" }]);
    expect(parseCommand("invoices")).toEqual([{ type: "navigate", path: "/invoices" }]);
    expect(parseCommand("bills kholo")).toEqual([{ type: "navigate", path: "/invoices" }]);
    expect(parseCommand("customers")).toEqual([{ type: "navigate", path: "/clients" }]);
    expect(parseCommand("settings")).toEqual([{ type: "navigate", path: "/settings" }]);
  });

  it("Devanagari commands", () => {
    expect(parseCommand("डैशबोर्ड में जाओ")).toEqual([{ type: "navigate", path: "/dashboard" }]);
    expect(parseCommand("इनवॉइस")).toEqual([{ type: "navigate", path: "/invoices" }]);
    expect(parseCommand("क्लाइंट")).toEqual([{ type: "navigate", path: "/clients" }]);
    expect(parseCommand("सेटिंग्स")).toEqual([{ type: "navigate", path: "/settings" }]);
    expect(parseCommand("रेट ५० हजार")).toEqual([{ type: "set_rate", rate: 50000 }]);
    expect(parseCommand("सेव कर दो और डाउनलोड कर दो")).toEqual([{ type: "save" }, { type: "download" }]);
  });

  it("amounts: k, lakh, hazaar, bare numbers", () => {
    expect(parseCommand("amount 50000")).toEqual([{ type: "set_rate", rate: 50000 }]);
    expect(parseCommand("rate 5k")).toEqual([{ type: "set_rate", rate: 5000 }]);
    expect(parseCommand("rate 2.5 lakh")).toEqual([{ type: "set_rate", rate: 250000 }]);
    expect(parseCommand("rate 2 lakh 50 hazaar")).toEqual([{ type: "set_rate", rate: 250000 }]);
    expect(parseCommand("50 hazaar")).toEqual([{ type: "set_rate", rate: 50000 }]);
    expect(parseCommand("5k")).toEqual([{ type: "set_rate", rate: 5000 }]);
    expect(parseCommand("rate 50,000")).toEqual([{ type: "set_rate", rate: 50000 }]);
    expect(parseNumber(["do", "hazaar"])).toBe(2000);
  });

  it("quantity", () => {
    expect(parseCommand("quantity 3")).toEqual([{ type: "set_quantity", quantity: 3 }]);
    expect(parseCommand("qty 5")).toEqual([{ type: "set_quantity", quantity: 5 }]);
  });

  it("client name vs client page", () => {
    expect(parseCommand("client fame fusion")).toEqual([{ type: "set_client", name: "Fame Fusion" }]);
    expect(parseCommand("client mein likho fame fusion")).toEqual([{ type: "set_client", name: "Fame Fusion" }]);
    expect(parseCommand("client")).toEqual([{ type: "navigate", path: "/clients" }]);
  });

  it("toolbar commands", () => {
    expect(parseCommand("save")).toEqual([{ type: "save" }]);
    expect(parseCommand("save kar do")).toEqual([{ type: "save" }]);
    expect(parseCommand("pdf")).toEqual([{ type: "download" }]);
    expect(parseCommand("undo")).toEqual([{ type: "undo" }]);
    expect(parseCommand("redo")).toEqual([{ type: "redo" }]);
    expect(parseCommand("proforma on")).toEqual([{ type: "toggle_proforma", value: true }]);
    expect(parseCommand("proforma off")).toEqual([{ type: "toggle_proforma", value: false }]);
  });

  it("unknown text never throws and has no side-effect actions", () => {
    expect(parseCommand("the weather is nice")).toEqual([{ type: "unknown", raw: "the weather is nice" }]);
    expect(parseCommand("rate")).toEqual([{ type: "unknown", raw: "rate" }]);
    expect(parseCommand("")).toEqual([]);
    expect(parseCommand("   ")).toEqual([]);
  });

  it("parses in under 10ms", () => {
    const t0 = performance.now();
    for (let i = 0; i < 50; i++) parseCommand("abhi isko save kar do aur download pe click kar do");
    expect((performance.now() - t0) / 50).toBeLessThan(10);
  });
});
