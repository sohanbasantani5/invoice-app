import { afterEach, describe, expect, it, vi } from "vitest";
import { parseCommand } from "@/lib/voice/command-parser";
import { isFastPath, parseIntentRequest, sanitizeActions } from "@/lib/voice/intent";
import { dayInMonth } from "@/lib/calendar/events";
import { POST } from "@/app/api/voice/intent/route";

const one = (s: string) => parseCommand(s)[0];

describe("local parser additions", () => {
  it("plural / singular navigation", () => {
    expect(one("setting")).toEqual({ type: "navigate", path: "/settings" });
    expect(one("dashboards")).toEqual({ type: "navigate", path: "/dashboard" });
  });
  it("calendar date", () => {
    expect(one("open 24th date on calendar")).toEqual({ type: "select_calendar_date", day: 24 });
    expect(one("select 24")).toEqual({ type: "select_calendar_date", day: 24 });
    expect(one("due date 15 days")).toEqual({ type: "set_due", days: 15 });
  });
  it("natural scrolling", () => {
    expect(one("move a little bit below")).toEqual({ type: "scroll", to: "down" });
    expect(one("move up")).toEqual({ type: "scroll", to: "up" });
  });
  it("deletes and edits rows without ever adding one", () => {
    expect(parseCommand("delete item 2")).toEqual([{ type: "delete_item", index: 1 }]);
    expect(parseCommand("आइटम में डिलीट करो दूसरा वाला")).toEqual([{ type: "delete_item", index: 1 }]);
    expect(parseCommand("change quantity 1 to 10")).toEqual([{ type: "set_quantity", quantity: 10, index: 0 }]);
    expect(parseCommand("item 2 rate 5000")).toEqual([{ type: "set_rate", rate: 5000, index: 1 }]);
    expect(one("delete item").type).toBe("unknown");
  });
});

describe("fast path", () => {
  it("covers single exact words only", () => {
    for (const s of ["dashboard", "Dashboards.", "setting", "save", "undo", "calendar"]) expect(isFastPath(s)).toBe(true);
    for (const s of ["open settings", "change quantity 1 to 10", "move below", "download"]) expect(isFastPath(s)).toBe(false);
  });
});

describe("model output validation", () => {
  const req = parseIntentRequest({ transcript: "delete the second one", items: [{ name: "a" }, { name: "b" }] })!;
  it("keeps valid actions and drops bad rows, paths and adds on delete", () => {
    const out = sanitizeActions(
      {
        actions: [
          { type: "delete_item", index: 1 },
          { type: "add_items", names: ["second"] },
          { type: "set_rate", rate: 10, index: 9 },
          { type: "navigate", path: "https://evil.example" },
          { type: "nonsense" },
        ],
      },
      req,
    );
    expect(out).toEqual([{ type: "delete_item", index: 1 }]);
    expect(sanitizeActions("garbage", req)).toEqual([]);
  });
  it("dayInMonth rejects days the month does not have", () => {
    expect(dayInMonth(2026, 1, 24)).toBe("2026-02-24");
    expect(dayInMonth(2026, 1, 31)).toBeNull();
  });
});

describe("POST /api/voice/intent", () => {
  const call = () => POST(new Request("http://localhost/api/voice/intent", { method: "POST", body: JSON.stringify({ transcript: "hi" }) }));
  afterEach(() => vi.unstubAllEnvs());
  it("falls back with 200 when GROQ_API_KEY is empty", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ fallback: true });
  });
});