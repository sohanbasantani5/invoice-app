// @react-pdf version of the filtered invoice list report. Rendered in the browser (same path as
// the per-invoice PDF) because bundling react-pdf into a Next server route breaks it. Built-in
// Helvetica, so no font file is needed; amounts are plain numbers with an "INR" note (no ₹ glyph).

import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { ReportModel, ReportRow } from "@/lib/invoice/report-model";
import { formatAmount } from "@/lib/format";

const ink = "#1B1D21";
const ink2 = "#565A61";
const ink3 = "#8A8D94";
const emerald = "#14533C";
const surface = "#F7F9F8";
const cardBorder = "#E4EBE7";
const headBg = "#F3F6F4";
const zebra = "#FAFBF9";
const divider = "#EDF1EE";

type Col = { key: keyof ReportRow; label: string; flex: number; align?: "right" | "center"; money?: boolean };

const COLUMNS: Col[] = [
  { key: "date", label: "Date", flex: 11 },
  { key: "number", label: "Invoice", flex: 14 },
  { key: "client", label: "Client", flex: 23 },
  { key: "totalPaise", label: "Amount", flex: 11, align: "right", money: true },
  { key: "tdsPaise", label: "TDS", flex: 9, align: "right", money: true },
  { key: "receivedPaise", label: "Received", flex: 11, align: "right", money: true },
  { key: "balancePaise", label: "Balance", flex: 11, align: "right", money: true },
  { key: "status", label: "Status", flex: 10, align: "center" },
];

const PILLS: Record<string, { bg: string; fg: string }> = {
  Paid: { bg: "#E8F5EE", fg: emerald },
  Overdue: { bg: "#FDECEC", fg: "#B42318" },
  Sent: { bg: "#EAF2FF", fg: "#1D4ED8" },
  Draft: { bg: "#F1F2F0", fg: "#525855" },
  "Part paid": { bg: "#FFF4DB", fg: "#9A5B00" },
  Cancelled: { bg: "#F1F2F0", fg: "#525855" },
};

const s = StyleSheet.create({
  page: { paddingTop: 0, paddingBottom: 40, paddingHorizontal: 32, fontFamily: "Helvetica", fontSize: 9, color: ink },
  accent: { height: 6, backgroundColor: emerald, marginHorizontal: -32 },
  row: { flexDirection: "row" },
  h1: { fontFamily: "Helvetica-Bold", fontSize: 20, color: emerald },
  label: { fontSize: 7, color: ink3, letterSpacing: 0.7 },
  muted: { color: ink2 },
  th: { fontSize: 7.5, color: ink2, letterSpacing: 0.5, fontFamily: "Helvetica-Bold" },
  cellText: { paddingVertical: 7 },
  card: { flex: 1, borderRadius: 8, borderWidth: 1, borderColor: cardBorder, backgroundColor: surface, paddingVertical: 10, paddingHorizontal: 12 },
  totals: { fontFamily: "Helvetica-Bold", fontSize: 13, marginTop: 5 },
  pill: { borderRadius: 8, paddingVertical: 2, paddingHorizontal: 7, fontSize: 7.5, fontFamily: "Helvetica-Bold" },
});

function SummaryCard({ label, value, tone, dark }: { label: string; value: string; tone: string; dark?: boolean }) {
  return (
    <View style={[s.card, dark ? { backgroundColor: emerald, borderColor: emerald } : {}]}>
      <Text style={[s.label, { color: dark ? "#BFE3D2" : tone }]}>{label.toUpperCase()}</Text>
      <Text style={[s.totals, { color: dark ? "#FFFFFF" : ink }]}>{value}</Text>
    </View>
  );
}

function StatusPill({ status }: { status: string }) {
  const p = PILLS[status] ?? PILLS.Draft;
  return (
    <View style={{ alignItems: "center" }}>
      <Text style={[s.pill, { backgroundColor: p.bg, color: p.fg }]}>{status}</Text>
    </View>
  );
}

export function InvoiceReportDocument({ model }: { model: ReportModel }) {
  const money = (paise: number) => formatAmount(paise);
  return (
    <Document title={`${model.title} report`} creator="Invoices" producer="Invoices">
      <Page size="A4" orientation="landscape" style={s.page} wrap>
        <View style={s.accent} fixed />

        <View style={[s.row, { justifyContent: "space-between", alignItems: "flex-end", marginTop: 22 }]}>
          <View>
            <Text style={s.h1}>Invoice report</Text>
            <Text style={[s.muted, { marginTop: 4 }]}>{model.filterLines.length ? model.filterLines.join("  ·  ") : "All invoices"}</Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={s.label}>REPORT DATE</Text>
            <Text style={{ marginTop: 3, fontFamily: "Helvetica-Bold" }}>{model.generatedOn}</Text>
            <Text style={[s.muted, { marginTop: 2 }]}>Amounts in {model.currency}</Text>
          </View>
        </View>

        <View style={[s.row, { marginTop: 14 }]} wrap={false}>
          <SummaryCard dark label="Invoiced" value={money(model.summary.invoiced)} tone={ink3} />
          <View style={{ width: 10 }} />
          <SummaryCard label="Received" value={money(model.summary.received)} tone={emerald} />
          <View style={{ width: 10 }} />
          <SummaryCard label="Outstanding" value={money(model.summary.outstanding)} tone="#B45309" />
          <View style={{ width: 10 }} />
          <SummaryCard label="TDS deducted" value={money(model.summary.tds)} tone="#64748B" />
        </View>

        <Text style={[s.muted, { marginTop: 8, fontSize: 8 }]}>
          {model.summary.count} invoice{model.summary.count === 1 ? "" : "s"} in this report
          {model.summary.excludedDraftsCancelled ? ` · ${model.summary.excludedDraftsCancelled} draft/cancelled excluded from totals` : ""}
          {model.summary.otherCurrency ? ` · ${model.summary.otherCurrency} in another currency not totalled` : ""}
        </Text>

        <View style={[s.row, { marginTop: 10, backgroundColor: headBg, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 6 }]} fixed>
          {COLUMNS.map((c) => (
            <Text
              key={c.key}
              style={[s.th, { flex: c.flex, textAlign: c.align ?? "left" }, c.key === "balancePaise" ? { paddingRight: 10 } : {}, c.key === "client" ? { paddingRight: 8 } : {}]}
            >
              {c.label.toUpperCase()}
            </Text>
          ))}
        </View>

        {model.rows.map((r, i) => (
          <View
            key={`${r.number}-${i}`}
            style={[s.row, { alignItems: "center", paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: divider }, i % 2 === 1 ? { backgroundColor: zebra } : {}]}
            wrap={false}
          >
            {COLUMNS.map((c) =>
              c.key === "status" ? (
                <View key={c.key} style={{ flex: c.flex }}>
                  <StatusPill status={r.status} />
                </View>
              ) : (
                <Text
                  key={c.key}
                  style={[
                    s.cellText,
                    { flex: c.flex, textAlign: c.align ?? "left" },
                    c.key === "balancePaise" ? { paddingRight: 10 } : {},
                    c.key === "client" ? { paddingRight: 8 } : {},
                    c.key === "number" ? { fontFamily: "Helvetica-Bold" } : {},
                  ]}
                  hyphenationCallback={(w) => [w]}
                >
                  {c.money ? money(Number(r[c.key]) || 0) : String(r[c.key])}
                </Text>
              ),
            )}
          </View>
        ))}

        {model.rows.length === 0 && <Text style={[s.muted, { marginTop: 14 }]}>No invoices match these filters.</Text>}

        <Text
          fixed
          style={[s.muted, { position: "absolute", bottom: 16, left: 32, right: 32, fontSize: 7.5, textAlign: "center", color: ink3 }]}
          render={({ pageNumber, totalPages }) => `Generated via Invoices · Page ${pageNumber} of ${totalPages}`}
        />
      </Page>
    </Document>
  );
}
