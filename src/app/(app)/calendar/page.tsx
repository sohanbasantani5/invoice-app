import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth/server";
import { PageHeader } from "@/components/shell/page-header";
import { todayISO } from "@/lib/format";
import { CalendarView } from "./calendar-view";
import type { CalendarInvoice } from "@/lib/calendar/events";

export const metadata = { title: "Calendar" };

export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const day = Number((await searchParams).day) || undefined;
  const { supabase, user } = await getUser();
  if (!user) redirect("/login");
  const { data } = await supabase
    .from("invoices")
    .select("id, invoice_number, issue_date, due_date, status, total_paise, currency, paid_at, buyer")
    .order("issue_date", { ascending: false })
    .limit(2000);
  const invoices: CalendarInvoice[] = (data ?? []).map((r) => ({
    id: r.id,
    invoice_number: r.invoice_number,
    issue_date: String(r.issue_date).slice(0, 10),
    due_date: r.due_date ? String(r.due_date).slice(0, 10) : null,
    status: r.status,
    total_paise: r.total_paise,
    currency: r.currency,
    paid_at: r.paid_at ? new Date(r.paid_at).toISOString() : null, // the driver returns a Date for timestamps
    client: ((r.buyer as { name?: string } | null)?.name ?? "") || "—",
  }));
  return (
    <div className="mx-auto max-w-[1280px] px-4 py-8 md:px-6">
      <PageHeader title="Calendar" description="Issue dates, due dates and payments for your invoices." />
      <CalendarView key={day ?? "today"} invoices={invoices} today={todayISO()} initialDay={day} />
    </div>
  );
}