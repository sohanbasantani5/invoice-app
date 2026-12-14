"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { STATES } from "@/lib/india/states";
import { gstinWarning } from "@/lib/validation/india";
import { createBusinessProfile } from "@/lib/actions/business-profiles";

/** "+ Add new profile": the few details needed to start, then straight into Settings for the rest. */
export function AddProfileDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [gstin, setGstin] = useState("");

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    start(async () => {
      const res = await createBusinessProfile({
        profile_label: String(f.get("profile_label") ?? ""),
        business_name: String(f.get("business_name") ?? ""),
        gstin: String(f.get("gstin") ?? ""),
        state_code: String(f.get("state_code") ?? ""),
        default_template_id: String(f.get("default_template_id") ?? "default"),
      });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        toast.error(res.error);
        return;
      }
      setErrors({});
      onOpenChange(false);
      toast.success("Profile created. Add its bank details, logo and signature here.");
      router.push("/settings?tab=profile");
      router.refresh();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setErrors({});
        onOpenChange(o);
      }}
      title="Add a business profile"
      description="Its own invoices, clients, items, numbering and branding, under this same login."
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Profile label" htmlFor="np-label" badge="required" error={errors.profile_label} helper="Only you see this, e.g. Agency or OPC Pvt Ltd.">
          <Input id="np-label" name="profile_label" maxLength={60} placeholder="Agency" autoFocus aria-invalid={!!errors.profile_label} />
        </Field>
        <Field label="Business / legal name" htmlFor="np-name" badge="required" error={errors.business_name}>
          <Input id="np-name" name="business_name" maxLength={120} placeholder="TOBC Entertainment (OPC) Private Limited" aria-invalid={!!errors.business_name} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="GSTIN" htmlFor="np-gstin" badge="optional" error={errors.gstin} warning={gstinWarning(gstin)}>
            <Input
              id="np-gstin"
              name="gstin"
              maxLength={15}
              className="font-mono uppercase"
              placeholder="27AAAAA0000A1Z5"
              value={gstin}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
              aria-invalid={!!errors.gstin}
            />
          </Field>
          <Field label="State" htmlFor="np-state" error={errors.state_code} helper={gstin ? "Taken from the GSTIN if left empty." : undefined}>
            <Select id="np-state" name="state_code" defaultValue="">
              <option value="">Select state</option>
              {STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Default template" htmlFor="np-template">
          <Select id="np-template" name="default_template_id" defaultValue="default">
            <option value="default">Classic</option>
            <option value="proforma-corporate">Proforma Corporate</option>
          </Select>
        </Field>
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Creating…" : "Create and switch"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
