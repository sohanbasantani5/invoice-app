"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { X } from "lucide-react";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { Field, Input, Select, Switch } from "@/components/ui/field";
import { Section } from "./section";
import { ClientPills } from "./client-pills";
import { BILL_TO_EXPAND_EVENT } from "@/lib/voice/section-events";
import type { InvoiceFormValues } from "@/lib/validation/invoice";
import type { ClientRow } from "@/types/database";
import { buyerFormFromClient } from "@/lib/invoice/document";
import { gstinWarning, panWarning, pincodeWarning, checkGstin } from "@/lib/validation/india";
import { EXPORT_STATE_CODE, STATES, stateLabel } from "@/lib/india/states";
import { parseIndianAddress } from "@/lib/address/parse-indian-address";
import { formatClientAddressLines } from "@/lib/address/format-client-address";
import { cleanTaxId } from "@/lib/invoice/tax-ids";

const CLIENT_TYPES = [
  { value: "individual", label: "Individual" },
  { value: "business_registered", label: "GST-registered business" },
  { value: "business_unregistered", label: "Unregistered business" },
  { value: "overseas", label: "Overseas" },
] as const;

type BillToView = "auto" | "summary" | "form" | "edit" | "change" | "slim";

export { BILL_TO_EXPAND_EVENT };

export function BillTo({
  clients,
  taxInvoice,
  onClientState,
}: {
  clients: ClientRow[];
  taxInvoice: boolean;
  /** Called when the client's state changes so place of supply can follow. */
  onClientState: (code: string) => void;
}) {
  const { register, setValue, control, getValues } = useFormContext<InvoiceFormValues>();
  const [buyer, clientId, saveClient, showClientEmail, sendReminders] = useWatch({
    control,
    name: ["buyer", "client_id", "save_client", "show_client_email", "send_reminders"],
  });
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [initialHasClient] = useState(() => {
    const existing = getValues("id") || getValues("client_id");
    return Boolean(existing && getValues("buyer.name")?.trim());
  });
  const [view, setView] = useState<BillToView>(initialHasClient ? "auto" : clients.length > 0 ? "slim" : "form");
  const previousClientId = useRef(clientId);
  const blur = (k: string) => () => setTouched((t) => ({ ...t, [k]: true }));

  useEffect(() => {
    const expand = () => setView("edit");
    document.addEventListener(BILL_TO_EXPAND_EVENT, expand);
    return () => document.removeEventListener(BILL_TO_EXPAND_EVENT, expand);
  }, []);

  // A client created from the new-client form becomes a saved client after the first save.
  useEffect(() => {
    if (clientId && !previousClientId.current && (view === "form" || view === "change" || view === "slim")) setView("summary");
    previousClientId.current = clientId;
  }, [clientId, view]);

  // A name typed (or spoken) while the slim box is showing shows the form instead, so it can be seen.
  const slim = view === "slim" && !buyer?.name?.trim();
  const showingSummary = view === "summary" || (view === "auto" && initialHasClient);

  const options = useMemo<ComboOption<ClientRow>[]>(
    () => clients.map((c) => ({ id: c.id, label: c.name, hint: c.city ?? undefined, value: c })),
    [clients],
  );

  function pick(c: ClientRow | null, name = "") {
    const b = c ? buyerFormFromClient(c) : { ...buyerFormFromClient(null), name };
    setValue("buyer", b, { shouldDirty: true });
    setValue("client_id", c?.id ?? null, { shouldDirty: true });
    setView(c ? "summary" : "form");
    onClientState(b.client_type === "overseas" ? EXPORT_STATE_CODE : (b.state_code ?? ""));
  }

  function changeClient() {
    pick(null);
    setView("change");
    setTimeout(() => document.getElementById("buyer-name")?.focus(), 0);
  }

  function onAddressPaste(event: React.ClipboardEvent<HTMLInputElement>) {
    const parsed = parseIndianAddress(event.clipboardData.getData("text"));
    if (!parsed) return;

    event.preventDefault();
    setValue("buyer.address_line1", parsed.address, { shouldDirty: true });
    if (parsed.city) setValue("buyer.city", parsed.city, { shouldDirty: true });
    if (parsed.pincode) setValue("buyer.pincode", parsed.pincode, { shouldDirty: true });
    if (parsed.stateCode) {
      setValue("buyer.state_code", parsed.stateCode, { shouldDirty: true });
      onClientState(parsed.stateCode);
    }
  }

  function onGstinBlur() {
    blur("gstin")();
    const gstin = cleanTaxId(getValues("buyer.gstin"));
    if (!gstin) return;
    const g = checkGstin(gstin);
    if (!g.ok) return;
    if (!getValues("buyer.state_code")) {
      setValue("buyer.state_code", g.stateCode, { shouldDirty: true });
      onClientState(g.stateCode);
    }
    if (!getValues("buyer.pan")) setValue("buyer.pan", g.pan, { shouldDirty: true });
    if (getValues("buyer.client_type") === "individual")
      setValue("buyer.client_type", "business_registered", { shouldDirty: true });
  }

  const type = buyer?.client_type ?? "individual";
  const gstNeeded = taxInvoice && type === "business_registered";
  const buyerGstin = cleanTaxId(buyer?.gstin);
  const buyerPan = cleanTaxId(buyer?.pan);
  const overseas = type === "overseas";
  const r = register;

  const summaryAddress = formatClientAddressLines(
    {
      address_line1: buyer?.address_line1,
      address_line2: buyer?.address_line2,
      city: buyer?.city,
      pincode: buyer?.pincode,
      state_code: buyer?.state_code,
      country: buyer?.country,
    },
    { includeState: false, includeCountry: false },
  );
  const summaryState = buyer?.state_code
    ? stateLabel(buyer.state_code) || buyer.state_code
    : buyer?.country && buyer.country !== "India"
      ? buyer.country
      : "";
  const summaryTax = [
    buyerGstin ? `GSTIN: ${buyerGstin}` : "",
    buyerPan ? `PAN: ${buyerPan}` : "",
  ].filter(Boolean);
  const summaryContact = [buyer?.email, buyer?.phone].filter(Boolean);

  const headerAction = slim ? (
    <button type="button" onClick={() => setView("form")} data-voice-label="Edit client details" className="text-xs font-medium text-accent hover:underline">
      Edit
    </button>
  ) : showingSummary ? (
    <div className="flex items-center gap-3">
      <button type="button" onClick={() => setView("edit")} data-voice-label="Edit client details" className="text-xs font-medium text-accent hover:underline">
        Edit
      </button>
      <button type="button" onClick={changeClient} data-voice-label="Change client" className="text-xs font-medium text-ink-2 hover:text-ink hover:underline">
        Change
      </button>
    </div>
  ) : view === "edit" ? (
    <button type="button" onClick={() => setView("summary")} className="text-xs font-medium text-accent hover:underline">
      Done
    </button>
  ) : null;

  return (
    <>
      <ClientPills clients={clients} activeId={clientId ?? null} onPick={(c) => pick(c)} onNew={changeClient} />
    <Section id="bill-to" title="Bill to" summary={buyer?.name || "No client yet"} action={headerAction}>
      {slim ? (
        <p className="rounded-xl border border-dashed border-border px-4 py-3 text-sm text-ink-3">Pick a saved client above, or press Edit to type a new one.</p>
      ) : showingSummary ? (
        <div className="rounded-xl border border-border bg-surface-2/40 px-4 py-3">
          <div className="font-semibold text-ink">{buyer?.name || "Client name"}</div>
          {summaryAddress.length > 0 && <div className="mt-1 text-sm text-ink-2">{summaryAddress.join(", ")}</div>}
          {(summaryState || summaryTax.length > 0 || summaryContact.length > 0) && (
            <div className="mt-2 flex flex-col gap-0.5 text-sm text-ink-2">
              {summaryState && <div>State: {summaryState}</div>}
              {summaryTax.map((line) => (
                <div key={line}>{line}</div>
              ))}
              {summaryContact.map((line) => (
                <div key={line}>{line}</div>
              ))}
            </div>
          )}
          {sendReminders && (
            <span className="mt-2 inline-flex rounded-full bg-surface px-2 py-0.5 text-[11px] text-ink-3 ring-1 ring-border">Reminders on</span>
          )}
        </div>
      ) : (
      <div className="flex flex-col gap-5">
        <Field label="Client / company name" htmlFor="buyer-name" badge="required">
          <div className="flex gap-2">
            <Combobox
              id="buyer-name"
              className="flex-1"
              value={buyer?.name ?? ""}
              onChange={(v) => setValue("buyer.name", v, { shouldDirty: true })}
              options={options}
              onSelect={(o) => pick(o.value)}
              onCreate={(text) => pick(null, text)}
              createLabel="New client"
              placeholder="Sample Client"
            />
            {clientId && (
              <button
                type="button"
                onClick={() => pick(null)}
                className="grid size-10 shrink-0 place-items-center rounded-lg border border-border text-ink-3 hover:bg-surface-2 hover:text-ink"
                aria-label="Clear client"
              >
                <X className="size-4 stroke-[1.5]" aria-hidden />
              </button>
            )}
          </div>
        </Field>

        <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2">
          <Field label="Client type" htmlFor="buyer-type" badge="optional" helper="Decides which details the checklist asks for.">
            <Select
              id="buyer-type"
              {...r("buyer.client_type", {
                onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                  if (e.target.value === "overseas") onClientState(EXPORT_STATE_CODE);
                },
              })}
            >
              {CLIENT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Contact person" htmlFor="buyer-contact" badge="optional">
            <Input id="buyer-contact" placeholder="Alex" {...r("buyer.contact_person")} />
          </Field>
          <Field
            label="GSTIN"
            htmlFor="buyer-gstin"
            badge={gstNeeded ? "gst" : "optional"}
            badgeHighlight={gstNeeded && !buyerGstin}
            helper="Needed if your client is GST-registered, so they can claim credit."
            warning={touched.gstin ? gstinWarning(buyer?.gstin) : null}
          >
            <Input
              id="buyer-gstin"
              className="font-mono uppercase"
              maxLength={15}
              placeholder="27ABCDE1234F1Z0"
              {...r("buyer.gstin", { onBlur: onGstinBlur })}
            />
          </Field>
          <Field label="PAN" htmlFor="buyer-pan" badge="optional" warning={touched.pan ? panWarning(buyer?.pan) : null}>
            <Input id="buyer-pan" className="font-mono uppercase" maxLength={10} placeholder="ABCDE1234F" {...r("buyer.pan", { onBlur: blur("pan") })} />
          </Field>
          <Field
            label="Address"
            htmlFor="buyer-address"
            badge="optional"
            className="sm:col-span-2"
            helper="Paste a full address to auto-fill City, PIN & State."
          >
            <Input
              id="buyer-address"
              placeholder="Office 12, Andheri East"
              {...r("buyer.address_line1")}
              onPaste={onAddressPaste}
            />
          </Field>
          <Field label="Address line 2" htmlFor="buyer-address2" badge="optional" className="sm:col-span-2">
            <Input id="buyer-address2" placeholder="Near metro station" {...r("buyer.address_line2")} />
          </Field>
          <Field label="City" htmlFor="buyer-city" badge="optional">
            <Input id="buyer-city" placeholder="Mumbai" {...r("buyer.city")} />
          </Field>
          <Field label="PIN code" htmlFor="buyer-pincode" badge="optional" warning={touched.pin && !overseas ? pincodeWarning(buyer?.pincode) : null}>
            <Input id="buyer-pincode" inputMode="numeric" placeholder="400069" {...r("buyer.pincode", { onBlur: blur("pin") })} />
          </Field>
          {overseas ? (
            <Field label="Country" htmlFor="buyer-country" badge="optional">
              <Input id="buyer-country" placeholder="United States" {...r("buyer.country")} />
            </Field>
          ) : (
            <Field label="State" htmlFor="buyer-state_code" badge="optional" helper="Sets the place of supply.">
              <Select
                id="buyer-state_code"
                {...r("buyer.state_code", {
                  onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onClientState(e.target.value),
                })}
              >
                <option value="">Select state</option>
                {STATES.filter((s) => s.code !== EXPORT_STATE_CODE).map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Email" htmlFor="buyer-email" badge="optional">
            <Input id="buyer-email" type="email" placeholder="client@email.com" {...r("buyer.email")} />
          </Field>
          <Field label="Phone" htmlFor="buyer-phone" badge="optional">
            <Input id="buyer-phone" type="tel" placeholder="+91 98765 43210" {...r("buyer.phone")} />
          </Field>
        </div>

        <div className="flex flex-col gap-3 border-t border-border pt-4">
          <Switch
            label="Show email on invoice"
            description="Prints the client's email under BILL TO."
            checked={!!showClientEmail}
            onChange={(e) => setValue("show_client_email", e.target.checked, { shouldDirty: true })}
          />
          <Switch
            label="Send overdue reminders"
            description="Turn on to send automatic overdue reminder emails for this invoice."
            checked={!!sendReminders}
            onChange={(e) => setValue("send_reminders", e.target.checked, { shouldDirty: true })}
          />
        </div>

        <label className="flex items-center gap-2 text-sm text-ink-2">
          <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={!!saveClient} onChange={(e) => setValue("save_client", e.target.checked)} />
          {clientId ? "Update this client's saved details" : "Save client for next time"}
        </label>
      </div>
      )}
    </Section>
    </>
  );
}
