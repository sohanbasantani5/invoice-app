import { describe, expect, it } from "vitest";
import { buildCalendarEvents, comingUp, eventsByDate, monthGrid, shiftMonth, type CalendarInvoice } from "@/lib/calendar/events";

const inv = (o: Partial<CalendarInvoice>): CalendarInvoice => ({
  id: "i1", invoice_number: "INV/1", issue_date: "2026-01-05", due_date: "2026-01-20", status: "sent",
  total_paise: 100000, currency: "INR", paid_at: null, client: "Acme", ...o,
});

describe("calendar events", () => {
  const today = "2026-01-10";
  it("an open invoice gives an issue event and a due event", () => {
    const e = buildCalendarEvents([inv({})], today);
    expect(e.map((x) => [x.date, x.kind])).toEqual([["2026-01-05", "issue"], ["2026-01-20", "due"]]);
  });
  it("past-due open invoices show as overdue", () => {
    const e = buildCalendarEvents([inv({ due_date: "2026-01-08" })], today);
    expect(e.some((x) => x.kind === "overdue" && x.date === "2026-01-08")).toBe(true);
    expect(e.some((x) => x.kind === "due")).toBe(false);
  });
  it("paid invoices show on the IST day they were paid and have no due event", () => {
    const e = buildCalendarEvents([inv({ status: "paid", paid_at: "2026-01-10T20:00:00Z" })], today);
    expect(e.find((x) => x.kind === "paid")?.date).toBe("2026-01-11");
    expect(e.some((x) => x.kind === "due" || x.kind === "overdue")).toBe(false);
  });
  it("drafts only show their issue date and cancelled invoices show nothing", () => {
    expect(buildCalendarEvents([inv({ status: "draft" })], today).map((x) => x.kind)).toEqual(["issue"]);
    expect(buildCalendarEvents([inv({ status: "cancelled" })], today)).toEqual([]);
  });
  it("groups by date and lists coming-up due dates soonest first", () => {
    const events = buildCalendarEvents(
      [inv({ id: "a", due_date: "2026-01-25" }), inv({ id: "b", due_date: "2026-01-12" }), inv({ id: "c", due_date: "2026-01-01" })],
      today,
    );
    expect(eventsByDate(events).get("2026-01-12")?.[0].invoiceId).toBe("b");
    expect(comingUp(events, today).map((x) => x.invoiceId)).toEqual(["b", "a"]);
  });
});

describe("month grid", () => {
  it("starts on Sunday and covers the whole month", () => {
    const g = monthGrid(2026, 0); // January 2026 starts on a Thursday
    expect(g[0][0].date).toBe("2025-12-28");
    expect(g[0][4]).toEqual({ date: "2026-01-01", inMonth: true });
    expect(g.flat().filter((c) => c.inMonth)).toHaveLength(31);
    expect(g.every((w) => w.length === 7)).toBe(true);
  });
  it("shiftMonth wraps years", () => {
    expect(shiftMonth(2026, 0, -1)).toEqual({ year: 2025, month: 11 });
    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, month: 0 });
  });
});