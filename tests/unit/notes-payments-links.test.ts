import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db/pool", () => ({ getPool: () => ({ query: async () => ({ rows: [] }) }) }));

import { GENERIC_DEFAULT_NOTES, PROFORMA_DEFAULT_NOTES, isProformaInvoice, proformaNotesFor } from "@/lib/invoice/proforma-notes";
import { receivedAdjustmentRow } from "@/lib/invoice/payment-math";
import { areLinked, linkUsers, linkedUserIds, unlinkUser } from "@/lib/profile/linked-accounts";

describe("proforma default notes", () => {
  it("fills empty or generic notes with the three proforma lines", () => {
    expect(PROFORMA_DEFAULT_NOTES.split("\n")).toEqual([
      "1. This is a proforma invoice issued for payment processing / advance payment reference.",
      "2. This document is not a Tax Invoice. A Tax Invoice will be issued as applicable.",
      "3. Subject to Palghar jurisdiction.",
    ]);
    expect(proformaNotesFor("")).toBe(PROFORMA_DEFAULT_NOTES);
    expect(proformaNotesFor(null)).toBe(PROFORMA_DEFAULT_NOTES);
    expect(proformaNotesFor(`  ${GENERIC_DEFAULT_NOTES}  `)).toBe(PROFORMA_DEFAULT_NOTES);
  });

  it("never overwrites notes the user typed", () => {
    expect(proformaNotesFor("Pay within 7 days please")).toBeNull();
    expect(proformaNotesFor(PROFORMA_DEFAULT_NOTES)).toBeNull();
  });

  it("treats the proforma switch or the Proforma Corporate template as proforma", () => {
    expect(isProformaInvoice({ is_proforma: true, template_id: "default" })).toBe(true);
    expect(isProformaInvoice({ is_proforma: false, template_id: "proforma-corporate" })).toBe(true);
    expect(isProformaInvoice({ is_proforma: false, template_id: "rose" })).toBe(false);
  });
});

describe("correct total received", () => {
  it("replaces payments with one row for the corrected amount, keeping recorded TDS", () => {
    const pays = [
      { amount_paise: 300000, tds_paise: 0, tds_rate: 0, method: "upi" },
      { amount_paise: 190000, tds_paise: 10000, tds_rate: 2, method: "bank_transfer" },
    ];
    expect(receivedAdjustmentRow(pays, 250000)).toEqual({ amountPaise: 250000, tdsPaise: 10000, tdsRate: 2, method: "bank_transfer" });
  });

  it("removes every payment when corrected to zero", () => {
    expect(receivedAdjustmentRow([{ amount_paise: 490000, tds_paise: 0, tds_rate: 0 }], 0)).toBeNull();
  });

  it("works when nothing was recorded yet (draft → partial)", () => {
    expect(receivedAdjustmentRow([], 250000)).toEqual({ amountPaise: 250000, tdsPaise: 0, tdsRate: 0, method: null });
  });
});

describe("linked accounts", () => {
  function fakeDb() {
    const rows: { group_key: string; user_id: string; created_at: number }[] = [];
    let t = 0;
    return {
      rows,
      async query(sql: string, params: unknown[] = []) {
        if (sql.includes("JOIN public.linked_account_groups g2")) {
          const keys = new Set(rows.filter((r) => r.user_id === params[0]).map((r) => r.group_key));
          return { rows: rows.filter((r) => keys.has(r.group_key)).map((r) => ({ user_id: r.user_id })) };
        }
        if (sql.startsWith("SELECT group_key")) {
          const ids = params[0] as string[];
          const r = rows.filter((x) => ids.includes(x.user_id)).sort((a, b) => a.created_at - b.created_at);
          return { rows: r.slice(0, 1).map((x) => ({ group_key: x.group_key })) };
        }
        if (sql.trimStart().startsWith("DELETE")) {
          const keys = new Set(rows.filter((r) => r.user_id === params[0]).map((r) => r.group_key));
          const gone = rows.filter((r) => r.user_id === params[1] && keys.has(r.group_key));
          for (const g of gone) rows.splice(rows.indexOf(g), 1);
          return { rows: gone.map(() => ({ id: "x" })) };
        }
        if (sql.startsWith("INSERT")) {
          const [key, user] = params as string[];
          if (!rows.some((r) => r.group_key === key && r.user_id === user)) rows.push({ group_key: key, user_id: user, created_at: t++ });
          return { rows: [] };
        }
        return { rows: [] };
      },
    };
  }

  it("an unlinked user only sees themself", async () => {
    expect(await linkedUserIds("a", fakeDb())).toEqual(["a"]);
    expect(await areLinked("a", "b", fakeDb())).toBe(false);
  });

  it("links two logins, then a third joins the same group", async () => {
    const db = fakeDb();
    const key = await linkUsers("sohan", "mohan", db);
    expect(await areLinked("sohan", "mohan", db)).toBe(true);
    expect(await areLinked("mohan", "sohan", db)).toBe(true);
    expect(await linkUsers("mohan", "tobc", db)).toBe(key);
    expect((await linkedUserIds("sohan", db)).sort()).toEqual(["mohan", "sohan", "tobc"]);
    expect(await areLinked("tobc", "stranger", db)).toBe(false);
  });

  it("merges two existing groups into one", async () => {
    const db = fakeDb();
    await linkUsers("a", "b", db);
    await linkUsers("c", "d", db);
    await linkUsers("b", "c", db);
    expect((await linkedUserIds("d", db)).sort()).toEqual(["a", "b", "c", "d"]);
  });
  it("unlinks one login without touching the others", async () => {
    const db = fakeDb();
    await linkUsers("sohan", "jero", db);
    await linkUsers("sohan", "mohan", db);
    expect(await unlinkUser("sohan", "jero", db)).toBe(1);
    expect((await linkedUserIds("sohan", db)).sort()).toEqual(["mohan", "sohan"]);
    expect(await linkedUserIds("jero", db)).toEqual(["jero"]);
    expect(await unlinkUser("sohan", "sohan", db)).toBe(0);
    expect(await unlinkUser("sohan", "stranger", db)).toBe(0);
  });
});