// Proforma Corporate — react-pdf twin of proforma_corporate-paper.tsx.

import { Document, Image, Page, Text, View } from "@react-pdf/renderer";
import { CancelledPdf, mm, registerPdfFonts, row, type PdfTemplateProps } from "./pdf-parts";

const NAVY = "#1B365D";
const ICE = "#E8EEF5";
const SLATE_BG = "#F4F7FA";
const BORDER_COLOR = "#CBD5E1";
const MUTED = "#475569";
const FOOTER_MUTED = "#64748B";

const DEFAULT_PROFORMA_NOTES = [
  "This is a Proforma Invoice for payment processing only and not a Tax Invoice.",
  "Please quote the PI No. while making the payment.",
  "Tax Invoice will be issued upon receipt of payment.",
];

function parseNotes(raw: string | null, isProforma: boolean): string[] {
  const lines = (raw ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^\d+[.)]\s*/, ""))
    .filter(Boolean);
  if (lines.length > 0) return lines;
  return isProforma ? DEFAULT_PROFORMA_NOTES : [];
}

export function ProformaCorporatePdf({ model: m, assets = {} }: PdfTemplateProps) {
  registerPdfFonts();
  const c = m.corporate;
  if (!c) return null;
  const notesList = parseNotes(m.notes || m.terms, c.isProforma);

  return (
    <Document title={`${c.title} ${m.number}`} author={c.supplier.name} creator="Invoices" producer="Invoices">
      <Page size="A4" style={{ fontFamily: "Inter", fontSize: 8.5, color: "#0F172A", lineHeight: 1.45, paddingVertical: mm(12), paddingHorizontal: mm(13) }}>
        {m.cancelled && <CancelledPdf />}

        {/* Header (Top Center, No Border) */}
        <View style={{ alignItems: "center", marginBottom: mm(5) }}>
          <Text style={{ fontSize: 15, fontWeight: 700, color: NAVY, letterSpacing: 0.8 }}>{c.title}</Text>
          {c.subtitle && (
            <Text style={{ fontSize: 8.5, color: MUTED, marginTop: mm(1) }}>
              For payment processing only — not a Tax Invoice
            </Text>
          )}
        </View>

        {/* Section 1: 3-Column Metadata Grid */}
        <View style={{ borderWidth: 1, borderColor: BORDER_COLOR, marginBottom: mm(6) }} wrap={false}>
          <View style={[row, { backgroundColor: ICE, borderBottomWidth: 1, borderColor: BORDER_COLOR }]}>
            <Text style={{ flex: 1, paddingVertical: mm(2), paddingHorizontal: mm(3.5), fontSize: 7.5, fontWeight: 700, color: NAVY, letterSpacing: 0.6, borderRightWidth: 1, borderColor: BORDER_COLOR }}>
              SUPPLIER
            </Text>
            <Text style={{ flex: 1, paddingVertical: mm(2), paddingHorizontal: mm(3.5), fontSize: 7.5, fontWeight: 700, color: NAVY, letterSpacing: 0.6, borderRightWidth: 1, borderColor: BORDER_COLOR }}>
              BILL TO
            </Text>
            <Text style={{ flex: 1, paddingVertical: mm(2), paddingHorizontal: mm(3.5), fontSize: 7.5, fontWeight: 700, color: NAVY, letterSpacing: 0.6 }}>
              {c.detailsLabel}
            </Text>
          </View>

          <View style={[row, { backgroundColor: "#fff" }]}>
            {/* SUPPLIER */}
            <View style={{ flex: 1, padding: mm(3.2), borderRightWidth: 1, borderColor: BORDER_COLOR }}>
              <Text style={{ fontWeight: 700, fontSize: 8.8, marginBottom: mm(1) }}>{c.supplier.name}</Text>
              {c.supplier.addressLines.map((line, i) => (
                <Text key={i} style={{ color: "#1E293B" }}>{line}</Text>
              ))}
              <View style={{ marginTop: mm(1.5) }}>
                {(c.supplier.stateName || c.supplier.stateCode) && (
                  <Text style={{ color: "#1E293B" }}>
                    {c.supplier.stateName ? `State: ${c.supplier.stateName}` : ""}
                    {c.supplier.stateName && c.supplier.stateCode ? " | " : ""}
                    {c.supplier.stateCode ? `State Code: ${c.supplier.stateCode}` : ""}
                  </Text>
                )}
                {c.supplier.contact && <Text style={{ color: "#1E293B" }}>Contact: {c.supplier.contact}</Text>}
                {c.supplier.email && <Text style={{ color: "#1E293B" }}>Email: {c.supplier.email}</Text>}
                {c.supplier.pan && <Text style={{ color: "#1E293B" }}>PAN: {c.supplier.pan}</Text>}
                {c.supplier.gstin && <Text style={{ color: "#1E293B" }}>GSTIN: {c.supplier.gstin}</Text>}
              </View>
            </View>

            {/* BILL TO */}
            <View style={{ flex: 1, padding: mm(3.2), borderRightWidth: 1, borderColor: BORDER_COLOR }}>
              <Text style={{ fontWeight: 700, fontSize: 8.8, marginBottom: mm(1) }}>{c.billTo.name}</Text>
              {c.billTo.addressLines.map((line, i) => (
                <Text key={i} style={{ color: "#1E293B" }}>{line}</Text>
              ))}
              <View style={{ marginTop: mm(1.5) }}>
                {c.billTo.gstin && <Text style={{ color: "#1E293B" }}>GSTIN: {c.billTo.gstin}</Text>}
                {c.billTo.pan && <Text style={{ color: "#1E293B" }}>PAN/IT No.: {c.billTo.pan}</Text>}
                {(c.billTo.stateName || c.billTo.stateCode) && (
                  <Text style={{ color: "#1E293B" }}>
                    {c.billTo.stateName ? `State: ${c.billTo.stateName}` : ""}
                    {c.billTo.stateName && c.billTo.stateCode ? " | " : ""}
                    {c.billTo.stateCode ? `State Code: ${c.billTo.stateCode}` : ""}
                  </Text>
                )}
              </View>
            </View>

            {/* PROFORMA / INVOICE DETAILS */}
            <View style={{ flex: 1, padding: mm(3.2) }}>
              {c.details.map((d) => (
                <Text key={d.label} style={{ marginBottom: mm(0.8), textAlign: "left" }}>
                  <Text style={{ color: MUTED }}>{d.label} </Text>
                  <Text style={{ fontWeight: 600 }}>{d.value}</Text>
                </Text>
              ))}
            </View>
          </View>
        </View>

        {/* Section 2: Items & GST Table */}
        <View style={{ borderWidth: 1, borderColor: BORDER_COLOR, marginBottom: mm(4) }}>
          <View style={[row, { backgroundColor: NAVY }]}>
            <Text style={{ width: mm(8), padding: mm(2), textAlign: "center", fontWeight: 600, color: "#fff" }}>#</Text>
            <Text style={{ flex: 1, padding: mm(2), fontWeight: 600, color: "#fff" }}>Description</Text>
            <Text style={{ width: mm(20), padding: mm(2), textAlign: "center", fontWeight: 600, color: "#fff" }}>HSN/SAC</Text>
            <Text style={{ width: mm(28), padding: mm(2), textAlign: "right", fontWeight: 600, color: "#fff" }}>Amount / Taxable Value</Text>
            <Text style={{ width: mm(14), padding: mm(2), textAlign: "right", fontWeight: 600, color: "#fff" }}>GST %</Text>
            <Text style={{ width: mm(24), padding: mm(2), textAlign: "right", fontWeight: 600, color: "#fff" }}>Total</Text>
          </View>

          {m.rows.map((r) => (
            <View key={r.n} style={[row, { borderBottomWidth: 1, borderColor: BORDER_COLOR }]} wrap={false}>
              <Text style={{ width: mm(8), padding: mm(2.2), textAlign: "center", borderRightWidth: 1, borderColor: BORDER_COLOR }}>{r.n}</Text>
              <View style={{ flex: 1, padding: mm(2.2), borderRightWidth: 1, borderColor: BORDER_COLOR }}>
                <Text style={{ fontWeight: 600 }}>{r.name}</Text>
                {r.description && <Text style={{ color: MUTED, fontSize: 7.5, marginTop: mm(0.5) }}>{r.description}</Text>}
              </View>
              <Text style={{ width: mm(20), padding: mm(2.2), textAlign: "center", borderRightWidth: 1, borderColor: BORDER_COLOR }}>{r.sac || "—"}</Text>
              <Text style={{ width: mm(28), padding: mm(2.2), textAlign: "right", borderRightWidth: 1, borderColor: BORDER_COLOR }}>{r.taxable}</Text>
              <Text style={{ width: mm(14), padding: mm(2.2), textAlign: "right", borderRightWidth: 1, borderColor: BORDER_COLOR }}>{r.gst}</Text>
              <Text style={{ width: mm(24), padding: mm(2.2), textAlign: "right", fontWeight: 600 }}>{r.taxable}</Text>
            </View>
          ))}

          {c.taxRows.map((t) => (
            <View key={t.label} style={[row, { borderBottomWidth: 1, borderColor: BORDER_COLOR }]}>
              <Text style={{ width: mm(8), padding: mm(2), borderRightWidth: 1, borderColor: BORDER_COLOR }} />
              <Text style={{ flex: 1, padding: mm(2), textAlign: "left", borderRightWidth: 1, borderColor: BORDER_COLOR, color: "#1E293B" }}>{t.label}</Text>
              <Text style={{ width: mm(20), padding: mm(2), borderRightWidth: 1, borderColor: BORDER_COLOR }} />
              <Text style={{ width: mm(28), padding: mm(2), borderRightWidth: 1, borderColor: BORDER_COLOR }} />
              <Text style={{ width: mm(14), padding: mm(2), borderRightWidth: 1, borderColor: BORDER_COLOR }} />
              <Text style={{ width: mm(24), padding: mm(2), textAlign: "right", fontWeight: 600 }}>{t.value}</Text>
            </View>
          ))}

          <View style={[row, { backgroundColor: ICE }]}>
            <Text style={{ width: mm(8), padding: mm(2.5), borderRightWidth: 1, borderColor: BORDER_COLOR }} />
            <Text style={{ flex: 1, padding: mm(2.5), textAlign: "left", fontWeight: 700, fontSize: 9, borderRightWidth: 1, borderColor: BORDER_COLOR }}>{c.totalLabel}</Text>
            <Text style={{ width: mm(20), padding: mm(2.5), borderRightWidth: 1, borderColor: BORDER_COLOR }} />
            <Text style={{ width: mm(28), padding: mm(2.5), borderRightWidth: 1, borderColor: BORDER_COLOR }} />
            <Text style={{ width: mm(14), padding: mm(2.5), borderRightWidth: 1, borderColor: BORDER_COLOR }} />
            <Text style={{ width: mm(24), padding: mm(2.5), textAlign: "right", fontWeight: 700, fontSize: 9 }}>{c.totalValue}</Text>
          </View>

          {c.settlementRows.map((s) => (
            <View key={s.label} style={[row, { borderTopWidth: 1, borderColor: BORDER_COLOR }]}>
              <Text style={{ width: mm(8), padding: mm(1.8), borderRightWidth: 1, borderColor: BORDER_COLOR }} />
              <Text style={{ flex: 1, padding: mm(1.8), textAlign: "left", color: MUTED, borderRightWidth: 1, borderColor: BORDER_COLOR }}>{s.label}</Text>
              <Text style={{ width: mm(20), padding: mm(1.8), borderRightWidth: 1, borderColor: BORDER_COLOR }} />
              <Text style={{ width: mm(28), padding: mm(1.8), borderRightWidth: 1, borderColor: BORDER_COLOR }} />
              <Text style={{ width: mm(14), padding: mm(1.8), borderRightWidth: 1, borderColor: BORDER_COLOR }} />
              <Text style={{ width: mm(24), padding: mm(1.8), textAlign: "right", fontWeight: 600 }}>{s.value}</Text>
            </View>
          ))}
        </View>

        {/* Section 3: Amount in Words (Unbordered) */}
        <View style={{ marginBottom: mm(6), paddingLeft: 20 }}>
          <Text>
            <Text style={{ color: MUTED }}>Amount in words: </Text>
            <Text style={{ fontWeight: 400 }}>{c.amountInWords}</Text>
          </Text>
          {c.taxInWords && (
            <Text style={{ marginTop: mm(0.8) }}>
              <Text style={{ color: MUTED }}>Tax amount in words: </Text>
              <Text style={{ fontWeight: 400 }}>{c.taxInWords}</Text>
            </Text>
          )}
        </View>

        {/* Section 4: Centered Floating Bank Details & Notes Box */}
        <View
          style={[
            row,
            {
              width: "74%",
              alignSelf: "center",
              backgroundColor: SLATE_BG,
              borderWidth: 1,
              borderColor: BORDER_COLOR,
              paddingVertical: mm(3.5),
              paddingHorizontal: mm(4.5),
              marginBottom: mm(8),
            },
          ]}
          wrap={false}
        >
          <View style={{ width: "45%", paddingRight: mm(3) }}>
            <Text style={{ fontWeight: 700, color: NAVY, marginBottom: mm(1) }}>Bank Details</Text>
            {c.bank.name && <Text><Text style={{ color: MUTED }}>Bank: </Text>{c.bank.name}</Text>}
            {c.bank.accountNumber && <Text><Text style={{ color: MUTED }}>Account No.: </Text>{c.bank.accountNumber}</Text>}
            {c.bank.branch && <Text><Text style={{ color: MUTED }}>Branch: </Text>{c.bank.branch}</Text>}
            {c.bank.ifsc && <Text><Text style={{ color: MUTED }}>IFSC: </Text>{c.bank.ifsc}</Text>}
          </View>
          <View style={{ width: "55%" }}>
            <Text style={{ fontWeight: 700, color: NAVY, marginBottom: mm(1) }}>Notes</Text>
            {(() => {
              const raw = (m.notes || m.terms || "").trim();
              if (raw && /^\s*\d+[.)]/m.test(raw)) {
                return <Text style={{ color: "#1E293B" }}>{raw}</Text>;
              }
              return notesList.map((n, i) => (
                <Text key={i} style={{ marginBottom: mm(0.5), color: "#1E293B" }}>{i + 1}. {n}</Text>
              ));
            })()}
          </View>
        </View>

        {/* Section 5: Right-Aligned Signatory Block */}
        <View style={{ minWidth: 280, alignSelf: "flex-end", alignItems: "center", marginRight: 16, marginTop: "auto", paddingTop: mm(4) }} wrap={false}>
          <Text style={{ fontWeight: 400, textAlign: "center" }}>For {c.supplier.name}</Text>
          {c.showStampName && (
            <Text style={{ fontWeight: 700, fontSize: 7.5, textAlign: "center", marginTop: mm(0.5) }}>{c.stampName || c.supplier.name}</Text>
          )}
          <View style={{ alignItems: "center", marginVertical: mm(2), minHeight: 54, justifyContent: "center" }}>
            {m.signature.enabled && assets.signatureUrl && (
              <Image src={assets.signatureUrl} style={{ height: 54, maxWidth: 140, objectFit: "contain" }} />
            )}
          </View>
          <Text style={{ fontSize: 7.5, fontWeight: 700, letterSpacing: 0.6, textAlign: "center" }}>
            {(c.signatoryDesignation || "DIRECTOR").toUpperCase()}
          </Text>
          <Text style={{ fontWeight: 600, color: MUTED, textAlign: "center" }}>Authorised Signatory</Text>
        </View>

        {/* Bottom Centered Muted Footer */}
        <Text style={{ textAlign: "center", color: FOOTER_MUTED, fontSize: 7.5, marginTop: mm(6) }}>
          {c.footerCaption}
        </Text>
      </Page>
    </Document>
  );
}
