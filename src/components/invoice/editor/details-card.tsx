"use client";

import { useEffect, useRef } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { Field, Input, Select, Switch } from "@/components/ui/field";
import { Section } from "./section";
import type { InvoiceFormValues } from "@/lib/validation/invoice";
import type { GstStatus } from "@/types/database";
import { allowedDocTypes, DOC_LABELS, suggestBillOfSupply } from "@/lib/invoice/doc-type";
import { STATES } from "@/lib/india/states";
import { invoiceNumberError } from "@/lib/validation/india";
import { addDaysISO, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { GENERIC_DEFAULT_NOTES, PROFORMA_DEFAULT_NOTES, isProformaInvoice, proformaNotesFor } from "@/lib/invoice/proforma-notes";

export function DetailsCard({
  gstStatus,
  numberError,
  onPlaceOfSupplyTouched,
  isNew,
  part = "all",
}: {
  gstStatus: GstStatus;
  numberError?: string | null;
  onPlaceOfSupplyTouched: () => void;
  isNew: boolean;
  /**
   * Which fields to draw. "all" is the original card. The redesigned editor places the parts
   * separately: "meta" (type, number, dates), "tax" (place of supply, reference, proforma, reverse
   * charge), "ship" (delivery address) and "proforma" (stamp and per-invoice overrides).
   * Each field is drawn by exactly one part, so form registration is unchanged.
   */
  part?: "all" | "meta" | "tax" | "ship" | "proforma";
}) {
  const { register, setValue, getValues, control } = useFormContext<InvoiceFormValues>();
  const [docType, isProforma, templateId, number, autoNumber, issue, due, pos, lines, ship] = useWatch({
    control,
    name: ["doc_type", "is_proforma", "template_id", "invoice_number", "auto_number", "issue_date", "due_date", "place_of_supply_code", "lines", "ship_to_enabled"],
  });
  const taxInvoice = docType === "tax_invoice";

  // Standard and proforma notes are two separate buffers. The form keeps one `notes` field (what is
  // saved and previewed); switching between proforma and any other template swaps which buffer it
  // shows, so proforma wording never lands on a regular invoice and standard notes are never lost.
  const proforma = isProformaInvoice({ is_proforma: isProforma, template_id: templateId });
  const notesValue = useWatch({ control, name: "notes" }) ?? "";
  const buffers = useRef<{ mode: boolean; standard: string; proforma: string } | null>(null);
  useEffect(() => {
    if (part !== "all" && part !== "meta") return; // one part owns the notes rule
    let b = buffers.current;
    if (b === null) {
      // First run: the current notes belong to whichever mode this invoice is in now.
      const current = getValues("notes") ?? "";
      b = proforma
        ? { mode: true, standard: GENERIC_DEFAULT_NOTES, proforma: PROFORMA_DEFAULT_NOTES }
        : { mode: false, standard: current, proforma: PROFORMA_DEFAULT_NOTES };
      if (proforma) {
        const t = current.trim();
        if (!isNew) b.proforma = t === "" ? PROFORMA_DEFAULT_NOTES : current;
        else {
          const filled = proformaNotesFor(current); // null = user's own default notes, keep them
          b.proforma = filled ?? current;
          if (filled === null) b.standard = current;
        }
        if (b.proforma !== current) setValue("notes", b.proforma, { shouldDirty: isNew });
      }
      buffers.current = b;
      return;
    }
    if (b.mode !== proforma) {
      b.mode = proforma;
      setValue("notes", proforma ? b.proforma : b.standard, { shouldDirty: true });
      return;
    }
    if (proforma) b.proforma = notesValue;
    else b.standard = notesValue;
  }, [proforma, notesValue, isNew, getValues, setValue, part]);  const rates = (lines ?? []).filter((l) => l.name?.trim()).map((l) => Number(l.gst_rate) || 0);
  const chips = [
    { label: "On receipt", days: 0 },
    { label: "7 days", days: 7 },
    { label: "15 days", days: 15 },
    { label: "30 days", days: 30 },
  ];
  const r = register;
  const numErr = numberError ?? (number ? invoiceNumberError(number) : null);
  const show = (p: "meta" | "tax" | "ship" | "proforma") => part === "all" || part === p;
  // Redesigned layout: on a proforma, Reference / Reference date / PI No. live in the proforma card.
  const split = part !== "all";
  const pf = proformaLike(isProforma, templateId);
  const refInProformaCard = split && pf;
  const SECTION = {
    all: { id: "details", title: "Invoice details" },
    meta: { id: "details", title: "Invoice details" },
    tax: { id: "details-tax", title: "Tax & reference" },
    ship: { id: "details-ship", title: "Delivery address" },
    proforma: { id: "details-proforma", title: "Proforma Corporate details & overrides" },
  }[part];

  return (
    <Section id={SECTION.id} title={SECTION.title} summary={`${number || "New"} · ${formatDate(issue)}`}>
      <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2">
        {show("meta") && (
          <>
        <Field label="Document type" htmlFor="doc_type" badge="required">
          <Select
            id="doc_type"
            value={isProforma ? "proforma" : docType}
            onChange={(e) => {
              const val = e.target.value;
              if (val === "proforma") {
                setValue("is_proforma", true, { shouldDirty: true });
                setValue("doc_type", "tax_invoice", { shouldDirty: true });
                setValue("template_id", "proforma-corporate", { shouldDirty: true });
              } else {
                setValue("is_proforma", false, { shouldDirty: true });
                if (templateId === "proforma-corporate") setValue("template_id", "default", { shouldDirty: true });
                setValue("doc_type", val as InvoiceFormValues["doc_type"], { shouldDirty: true });
              }
            }}
          >
            {allowedDocTypes(gstStatus).map((t) => (
              <option key={t} value={t}>
                {DOC_LABELS[t]}
              </option>
            ))}
            <option value="proforma">Proforma invoice</option>
          </Select>
        </Field>
        <Field
          label={isProforma || templateId === "proforma-corporate" ? "Invoice No." : "Invoice number"}
          htmlFor="invoice_number"
          badge="required"
          error={numErr}
          helper={isNew && autoNumber ? "Next number — confirmed when you save." : "Max 16 characters: letters, digits, - and /."}
        >
          <Input
            id="invoice_number"
            className="font-mono"
            maxLength={16}
            {...r("invoice_number", { onChange: () => setValue("auto_number", false) })}
          />
        </Field>
        <Field label={isProforma || templateId === "proforma-corporate" ? "Proforma Date" : "Issue date"} htmlFor="issue_date" badge="required">
          <Input id="issue_date" type="date" {...r("issue_date")} />
        </Field>
        {pf && !split && (
          <Field label="PI No." htmlFor="top-pi-no" badge="optional">
            <Input id="top-pi-no" className="font-mono" placeholder="PI-26-27/001" {...r("seller_override.pi_number")} />
          </Field>
        )}
        <Field
          label="Due date"
          htmlFor="due_date"
          badge="optional"
          warning={due && issue && due < issue ? "Due date is before the issue date." : null}
        >
          <Input id="due_date" type="date" {...r("due_date")} />
        </Field>
        <div className="-mt-3 flex flex-wrap gap-1.5 sm:col-span-2">
          {chips.map((c) => {
            const v = issue ? addDaysISO(issue, c.days) : "";
            return (
              <button
                key={c.label}
                type="button"
                onClick={() => setValue("due_date", v, { shouldDirty: true })}
                className={cn(
                  "h-8 rounded-full border px-3 text-xs",
                  due === v ? "border-accent bg-accent-soft text-accent" : "border-border text-ink-2 hover:bg-surface-2",
                )}
              >
                {c.label}
              </button>
            );
          })}
        </div>
          </>
        )}
        {show("tax") && (
          <>
        <Field
          label="Place of supply"
          htmlFor="place_of_supply_code"
          badge={taxInvoice ? "gst" : "optional"}
          badgeHighlight={taxInvoice && !pos}
          helper="Same state as yours → CGST + SGST. Other state → IGST."
        >
          <Select id="place_of_supply_code" {...r("place_of_supply_code", { onChange: onPlaceOfSupplyTouched })}>
            <option value="">Select state</option>
            {STATES.map((s) => (
              <option key={s.code} value={s.code}>
                {s.name} ({s.code})
              </option>
            ))}
          </Select>
        </Field>
        {!refInProformaCard && (
          <>
            <Field label={pf ? "Reference Tax Invoice No." : "PO / reference no."} htmlFor="reference" badge="optional">
              <Input id="reference" placeholder="26-27/018" {...r("reference")} />
            </Field>
            <Field label="Reference date" htmlFor="reference_date" badge="optional">
              <Input id="reference_date" type="date" {...r("reference_date")} />
            </Field>
          </>
        )}
        {taxInvoice && (
          <div className="sm:col-span-2">
            <Switch label="Tax payable on reverse charge" description="Usually No for freelancers." {...r("reverse_charge")} />
          </div>
        )}
        {suggestBillOfSupply(gstStatus, rates) && docType === "tax_invoice" && (
          <p className="rounded-lg bg-accent-soft px-3 py-2 text-sm text-accent sm:col-span-2">
            Every item is 0% GST — a <button type="button" className="font-medium underline" onClick={() => setValue("doc_type", "bill_of_supply", { shouldDirty: true })}>Bill of supply</button> may fit better.
          </p>
        )}
          </>
        )}
        {show("ship") && (
          <>
        <div className="sm:col-span-2">
          <Switch data-voice-label="Different delivery address switch" label="Different delivery address" description="Adds a “Ship to” block." {...r("ship_to_enabled")} />
        </div>
        {ship && (
          <>
            <Field label="Ship to name" htmlFor="ship-name" badge="optional">
              <Input id="ship-name" {...r("ship_to.name")} />
            </Field>
            <Field label="Ship to address" htmlFor="ship-address" badge="optional">
              <Input id="ship-address" {...r("ship_to.address_line1")} />
            </Field>
            <Field label="City" htmlFor="ship-city" badge="optional">
              <Input id="ship-city" {...r("ship_to.city")} />
            </Field>
            <Field label="State" htmlFor="ship-state" badge="optional">
              <Select id="ship-state" {...r("ship_to.state_code")}>
                <option value="">Select state</option>
                {STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </Select>
            </Field>
          </>
        )}
          </>
        )}
        {show("proforma") && split && pf && (
          <>
            <Field label="Reference Tax Invoice No." htmlFor="reference" badge="optional">
              <Input id="reference" placeholder="26-27/018" {...r("reference")} />
            </Field>
            <Field label="Reference Date" htmlFor="reference_date" badge="optional">
              <Input id="reference_date" type="date" {...r("reference_date")} />
            </Field>
            <Field label="PI No." htmlFor="so-pi" badge="optional">
              <Input id="so-pi" className="font-mono" placeholder="PI-26-27/001" {...r("seller_override.pi_number")} />
            </Field>
            <Field label="Invoice No. (on the proforma)" htmlFor="so-inv-no" badge="optional">
              <Input id="so-inv-no" className="font-mono" placeholder="28" {...r("seller_override.proforma_invoice_no")} />
            </Field>
            <div className="sm:col-span-2">
              <Switch
                label="Show company stamp sub-name"
                description="Adds a bold company name line below “For <Supplier>”."
                {...r("seller_override.show_stamp_name")}
              />
            </div>
            <Field label="Supplier / Business Name" htmlFor="so-name" badge="optional">
              <Input id="so-name" placeholder="YOUR COMPANY PRIVATE LIMITED" {...r("seller_override.business_name")} />
            </Field>
            <Field label="Company Stamp / Sub-Name" htmlFor="so-stamp" badge="optional">
              <Input id="so-stamp" placeholder="YOUR COMPANY PRIVATE LIMITED" {...r("seller_override.company_stamp")} />
            </Field>
            <Field label="Signatory Designation" htmlFor="so-desig" badge="optional">
              <Input id="so-desig" placeholder="DIRECTOR" {...r("seller_override.signatory_designation")} />
            </Field>
            <p className="self-end pb-2 text-xs text-ink-3">Blank fields use your Settings profile. These apply to this invoice only.</p>
          </>
        )}
        {show("proforma") && !split && (
          <>
        {(templateId === "proforma-corporate" || isProforma) && (
          <div className="sm:col-span-2">
            <Switch
              label="Show company stamp sub-name"
              description='Shows bold company name line below "For <Supplier>"'
              {...r("seller_override.show_stamp_name")}
            />
          </div>
        )}
        {templateId === "proforma-corporate" && (
          <details className="sm:col-span-2 rounded-lg border border-border bg-bg-subtle/50 p-3">
            <summary className="cursor-pointer text-sm font-medium text-ink">
              Supplier, Bank &amp; Signatory Override (This Invoice Only)
            </summary>
            <p className="mt-1 text-xs text-ink-3">
              Leave any field blank to use your default Settings profile.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Supplier / Business Name" htmlFor="so-name">
                <Input id="so-name" placeholder="YOUR COMPANY PRIVATE LIMITED" {...r("seller_override.business_name")} />
              </Field>
              <Field label="Company Stamp / Sub-Name" htmlFor="so-stamp">
                <Input id="so-stamp" placeholder="YOUR COMPANY PRIVATE LIMITED" {...r("seller_override.company_stamp")} />
              </Field>
              <Field label="Signatory Designation" htmlFor="so-desig">
                <Input id="so-desig" placeholder="DIRECTOR" {...r("seller_override.signatory_designation")} />
              </Field>
              <Field label="PI No." htmlFor="so-pi">
                <Input id="so-pi" className="font-mono" placeholder="PI-26-27/001" {...r("seller_override.pi_number")} />
              </Field>
              <Field label="Invoice No." htmlFor="so-inv-no">
                <Input id="so-inv-no" className="font-mono" placeholder="28" {...r("seller_override.proforma_invoice_no")} />
              </Field>
            </div>
          </details>
        )}
          </>
        )}
      </div>
    </Section>
  );
}

function proformaLike(isProforma: boolean | undefined, templateId: string | undefined) {
  return Boolean(isProforma) || templateId === "proforma-corporate";
}
