"use client";

import { Cancelled, Flash, sheet, type TemplateProps } from "./html-parts";

const NAVY = "#1B365D";
const ICE = "#E8EEF5";
const SLATE_BG = "#F4F7FA";
const BORDER = "1px solid #CBD5E1";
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

export function ProformaCorporatePaper({ model: m, assets = {}, highlight }: TemplateProps) {
  const c = m.corporate;
  if (!c) return null;
  const notesList = parseNotes(m.notes || m.terms, c.isProforma);

  return (
    <article
      className="invoice-paper"
      style={sheet({
        background: "#fff",
        color: "#0F172A",
        fontSize: "8.5pt",
        lineHeight: 1.45,
        padding: "12mm 13mm",
        fontVariantNumeric: "tabular-nums",
      })}
    >
      {m.cancelled && <Cancelled />}

      {/* Header (Top Center, No Border) */}
      <Flash watch={[c.title, c.subtitle]} enabled={highlight}>
        <header style={{ textAlign: "center", marginBottom: "5mm" }}>
          <div style={{ fontSize: "15pt", fontWeight: 700, color: NAVY, letterSpacing: "0.05em", textTransform: "uppercase" }}>
            {c.title}
          </div>
          {c.subtitle && (
            <div style={{ fontSize: "8.5pt", color: MUTED, marginTop: "1mm" }}>
              For payment processing only — not a Tax Invoice
            </div>
          )}
        </header>
      </Flash>

      {/* Section 1: 3-Column Metadata Grid */}
      <Flash watch={[c.supplier, c.billTo, c.details]} enabled={highlight}>
        <div style={{ border: BORDER, marginBottom: "6mm" }}>
          {/* Header Row */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", background: ICE, borderBottom: BORDER }}>
            <div style={{ padding: "2mm 3.5mm", fontSize: "7.5pt", fontWeight: 700, color: NAVY, letterSpacing: "0.06em", textTransform: "uppercase", borderRight: BORDER }}>
              SUPPLIER
            </div>
            <div style={{ padding: "2mm 3.5mm", fontSize: "7.5pt", fontWeight: 700, color: NAVY, letterSpacing: "0.06em", textTransform: "uppercase", borderRight: BORDER }}>
              BILL TO
            </div>
            <div style={{ padding: "2mm 3.5mm", fontSize: "7.5pt", fontWeight: 700, color: NAVY, letterSpacing: "0.06em", textTransform: "uppercase" }}>
              {c.detailsLabel}
            </div>
          </div>

          {/* Body Row */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", background: "#fff" }}>
            {/* SUPPLIER */}
            <div style={{ padding: "3mm 3.5mm", borderRight: BORDER, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: "8.8pt", marginBottom: "1mm", overflowWrap: "anywhere" }}>
                {c.supplier.name}
              </div>
              {c.supplier.addressLines.map((line, idx) => (
                <div key={idx} style={{ color: "#1E293B", overflowWrap: "anywhere" }}>{line}</div>
              ))}
              <div style={{ marginTop: "1.5mm", color: "#1E293B" }}>
                {(c.supplier.stateName || c.supplier.stateCode) && (
                  <div>
                    {c.supplier.stateName ? `State: ${c.supplier.stateName}` : ""}
                    {c.supplier.stateName && c.supplier.stateCode ? " | " : ""}
                    {c.supplier.stateCode ? `State Code: ${c.supplier.stateCode}` : ""}
                  </div>
                )}
                {c.supplier.contact && <div>Contact: {c.supplier.contact}</div>}
                {c.supplier.email && <div style={{ overflowWrap: "anywhere" }}>Email: {c.supplier.email}</div>}
                {c.supplier.pan && <div>PAN: {c.supplier.pan}</div>}
                {c.supplier.gstin && <div>GSTIN: {c.supplier.gstin}</div>}
              </div>
            </div>

            {/* BILL TO */}
            <div style={{ padding: "3mm 3.5mm", borderRight: BORDER, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: "8.8pt", marginBottom: "1mm", overflowWrap: "anywhere" }}>
                {c.billTo.name}
              </div>
              {c.billTo.addressLines.map((line, idx) => (
                <div key={idx} style={{ color: "#1E293B", overflowWrap: "anywhere" }}>{line}</div>
              ))}
              <div style={{ marginTop: "1.5mm", color: "#1E293B" }}>
                {c.billTo.gstin && <div>GSTIN: {c.billTo.gstin}</div>}
                {c.billTo.pan && <div>PAN/IT No.: {c.billTo.pan}</div>}
                {(c.billTo.stateName || c.billTo.stateCode) && (
                  <div>
                    {c.billTo.stateName ? `State: ${c.billTo.stateName}` : ""}
                    {c.billTo.stateName && c.billTo.stateCode ? " | " : ""}
                    {c.billTo.stateCode ? `State Code: ${c.billTo.stateCode}` : ""}
                  </div>
                )}
              </div>
            </div>

            {/* PROFORMA / INVOICE DETAILS */}
            <div style={{ padding: "3mm 3.5mm", minWidth: 0 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: "1mm" }}>
                {c.details.map((d) => (
                  <div key={d.label} style={{ textAlign: "left", overflowWrap: "anywhere" }}>
                    <span style={{ color: MUTED }}>{d.label} </span>
                    <span style={{ fontWeight: 600 }}>{d.value}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </Flash>

      {/* Section 2: Items & GST Table */}
      <Flash watch={[m.rows, c.taxRows, c.totalValue]} enabled={highlight}>
        <table style={{ width: "100%", borderCollapse: "collapse", border: BORDER, marginBottom: "4mm" }}>
          <thead>
            <tr style={{ background: NAVY, color: "#fff" }}>
              <th style={{ padding: "2.2mm 2.5mm", textAlign: "center", width: "8mm", fontWeight: 600 }}>#</th>
              <th style={{ padding: "2.2mm 3mm", textAlign: "left", fontWeight: 600 }}>Description</th>
              <th style={{ padding: "2.2mm 2.5mm", textAlign: "center", width: "20mm", fontWeight: 600 }}>HSN/SAC</th>
              <th style={{ padding: "2.2mm 3mm", textAlign: "right", width: "30mm", fontWeight: 600 }}>Amount / Taxable Value</th>
              <th style={{ padding: "2.2mm 2.5mm", textAlign: "right", width: "14mm", fontWeight: 600 }}>GST %</th>
              <th style={{ padding: "2.2mm 3mm", textAlign: "right", width: "26mm", fontWeight: 600 }}>Total</th>
            </tr>
          </thead>
          <tbody>
            {m.rows.map((r) => (
              <tr key={r.n} style={{ borderBottom: BORDER }}>
                <td style={{ padding: "2.5mm", textAlign: "center", borderRight: BORDER, verticalAlign: "top" }}>{r.n}</td>
                <td style={{ padding: "2.5mm 3mm", borderRight: BORDER, verticalAlign: "top" }}>
                  <div style={{ fontWeight: 600 }}>{r.name}</div>
                  {r.description && (
                    <div style={{ color: MUTED, fontSize: "7.8pt", whiteSpace: "pre-line", marginTop: "0.5mm" }}>
                      {r.description}
                    </div>
                  )}
                </td>
                <td style={{ padding: "2.5mm", textAlign: "center", borderRight: BORDER, verticalAlign: "top" }}>{r.sac || "—"}</td>
                <td style={{ padding: "2.5mm 3mm", textAlign: "right", borderRight: BORDER, verticalAlign: "top" }}>{r.taxable}</td>
                <td style={{ padding: "2.5mm", textAlign: "right", borderRight: BORDER, verticalAlign: "top" }}>{r.gst}</td>
                <td style={{ padding: "2.5mm 3mm", textAlign: "right", verticalAlign: "top", fontWeight: 600 }}>{r.taxable}</td>
              </tr>
            ))}

            {c.taxRows.map((t) => (
              <tr key={t.label} style={{ borderBottom: BORDER }}>
                <td style={{ padding: "2mm 2.5mm", borderRight: BORDER }} />
                <td style={{ padding: "2mm 3mm", textAlign: "left", borderRight: BORDER, color: "#1E293B" }}>
                  {t.label}
                </td>
                <td style={{ padding: "2mm 2.5mm", borderRight: BORDER }} />
                <td style={{ padding: "2mm 3mm", borderRight: BORDER }} />
                <td style={{ padding: "2mm 2.5mm", borderRight: BORDER }} />
                <td style={{ padding: "2mm 3mm", textAlign: "right", fontWeight: 600 }}>{t.value}</td>
              </tr>
            ))}

            <tr style={{ background: ICE, borderTop: BORDER }}>
              <td style={{ padding: "2.5mm 2.5mm", borderRight: BORDER }} />
              <td style={{ padding: "2.5mm 3mm", textAlign: "left", borderRight: BORDER, fontWeight: 700, fontSize: "9pt", color: "#0F172A" }}>
                {c.totalLabel}
              </td>
              <td style={{ padding: "2.5mm 2.5mm", borderRight: BORDER }} />
              <td style={{ padding: "2.5mm 3mm", borderRight: BORDER }} />
              <td style={{ padding: "2.5mm 2.5mm", borderRight: BORDER }} />
              <td style={{ padding: "2.5mm 3mm", textAlign: "right", fontWeight: 700, fontSize: "9pt", color: "#0F172A" }}>
                {c.totalValue}
              </td>
            </tr>

            {c.settlementRows.map((s) => (
              <tr key={s.label} style={{ borderTop: BORDER }}>
                <td style={{ padding: "1.8mm 2.5mm", borderRight: BORDER }} />
                <td style={{ padding: "1.8mm 3mm", textAlign: "left", borderRight: BORDER, color: MUTED }}>
                  {s.label}
                </td>
                <td style={{ padding: "1.8mm 2.5mm", borderRight: BORDER }} />
                <td style={{ padding: "1.8mm 3mm", borderRight: BORDER }} />
                <td style={{ padding: "1.8mm 2.5mm", borderRight: BORDER }} />
                <td style={{ padding: "1.8mm 3mm", textAlign: "right", fontWeight: 600 }}>{s.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Flash>

      {/* Section 3: Amount in Words (Unbordered) */}
      <Flash watch={[c.amountInWords, c.taxInWords]} enabled={highlight}>
        <div style={{ marginBottom: "6mm", paddingLeft: "20px" }}>
          <div>
            <span style={{ color: MUTED }}>Amount in words: </span>
            <span style={{ fontWeight: 400 }}>{c.amountInWords}</span>
          </div>
          {c.taxInWords && (
            <div style={{ marginTop: "0.8mm" }}>
              <span style={{ color: MUTED }}>Tax amount in words: </span>
              <span style={{ fontWeight: 400 }}>{c.taxInWords}</span>
            </div>
          )}
        </div>
      </Flash>

      {/* Section 4: Centered Floating Bank Details & Notes Box */}
      <div
        style={{
          width: "74%",
          margin: "0 auto 8mm",
          background: SLATE_BG,
          border: BORDER,
          padding: "3.5mm 4.5mm",
          display: "grid",
          gridTemplateColumns: "45% 55%",
          gap: "4mm",
          breakInside: "avoid",
        }}
      >
        <div>
          <div style={{ fontWeight: 700, color: NAVY, marginBottom: "1.2mm" }}>Bank Details</div>
          {c.bank.name && <div><span style={{ color: MUTED }}>Bank:</span> {c.bank.name}</div>}
          {c.bank.accountNumber && <div><span style={{ color: MUTED }}>Account No.:</span> {c.bank.accountNumber}</div>}
          {c.bank.branch && <div><span style={{ color: MUTED }}>Branch:</span> {c.bank.branch}</div>}
          {c.bank.ifsc && <div><span style={{ color: MUTED }}>IFSC:</span> {c.bank.ifsc}</div>}
        </div>
        <div>
          <div style={{ fontWeight: 700, color: NAVY, marginBottom: "1.2mm" }}>Notes</div>
          {(() => {
            const raw = (m.notes || m.terms || "").trim();
            if (raw && /^\s*\d+[.)]/m.test(raw)) {
              return <div style={{ color: "#1E293B", whiteSpace: "pre-line" }}>{raw}</div>;
            }
            if (notesList.length > 0) {
              return (
                <div style={{ color: "#1E293B" }}>
                  {notesList.map((n, idx) => (
                    <div key={idx} style={{ marginBottom: "0.5mm" }}>
                      {idx + 1}. {n}
                    </div>
                  ))}
                </div>
              );
            }
            return null;
          })()}
        </div>
      </div>

      {/* Section 5: Right-Aligned Signatory Block */}
      <div style={{ width: "auto", minWidth: "280px", textAlign: "center", marginLeft: "auto", marginRight: "16px", marginTop: "auto", paddingTop: "4mm", breakInside: "avoid" }}>
        <div style={{ fontWeight: 400, color: "#0F172A", whiteSpace: "nowrap" }}>For {c.supplier.name}</div>
        {c.showStampName && (
          <div style={{ fontWeight: 700, fontSize: "7.5pt", color: "#0F172A", marginTop: "0.5mm", whiteSpace: "nowrap" }}>
            {c.stampName || c.supplier.name}
          </div>
        )}
        <div style={{ margin: "2mm 0", minHeight: "54px", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
          {m.signature.enabled && assets.signatureUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={assets.signatureUrl} alt="Authorised Signatory" style={{ height: "72px", maxWidth: "185px", objectFit: "contain" }} />
          )}
        </div>
        <div style={{ fontSize: "7.5pt", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "#0F172A" }}>
          {c.signatoryDesignation || "DIRECTOR"}
        </div>
        <div style={{ fontWeight: 600, color: MUTED }}>Authorised Signatory</div>
      </div>

      {/* Bottom Centered Muted Footer */}
      <div style={{ textAlign: "center", color: FOOTER_MUTED, fontSize: "7.5pt", marginTop: "6mm" }}>
        {c.footerCaption}
      </div>
    </article>
  );
}
