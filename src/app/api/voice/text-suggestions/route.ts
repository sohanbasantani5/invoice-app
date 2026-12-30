import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { buildTextSuggestions, GENERIC_STARTERS, type SuggestionItem } from "@/lib/voice/text-suggestions";

export const runtime = "nodejs";

export async function GET() {
  const { user, db } = await getSession();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const [{ data: clients }, { data: invoices }] = await Promise.all([
    db.from("clients").select("id, name").order("name").limit(100),
    db.from("invoices").select("id, client_id, issue_date, total_paise").order("issue_date", { ascending: false }).limit(200),
  ]);

  const clientRows = clients ?? [];
  const invoiceRows = invoices ?? [];
  if (clientRows.length === 0) {
    return NextResponse.json({ suggestions: GENERIC_STARTERS });
  }

  // Only fetch items for each client's latest invoice.
  const seenClients = new Set<string>();
  const latestIds: string[] = [];
  for (const inv of invoiceRows) {
    if (!inv.client_id || seenClients.has(inv.client_id) || latestIds.length >= 20) continue;
    seenClients.add(inv.client_id);
    latestIds.push(inv.id);
  }
  const itemsByInvoice: Record<string, SuggestionItem[]> = {};
  if (latestIds.length > 0) {
    const { data: items } = await db
      .from("invoice_items")
      .select("invoice_id, name, rate_paise, position")
      .in("invoice_id", latestIds)
      .order("position", { ascending: true });
    for (const row of items ?? []) {
      const list = (itemsByInvoice[row.invoice_id] ??= []);
      list.push({ name: row.name, rate_paise: row.rate_paise });
    }
  }

  return NextResponse.json({
    suggestions: buildTextSuggestions(clientRows, invoiceRows, itemsByInvoice),
  });
}
