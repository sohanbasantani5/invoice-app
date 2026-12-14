"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/field";
import { ProfileAvatar } from "@/components/shell/profile-switcher";
import { AddProfileDialog } from "@/components/shell/add-profile-dialog";
import { switchBusinessProfile, updateBusinessProfile } from "@/lib/actions/business-profiles";
import type { ProfileSummary } from "@/lib/profile/mapping";

const TEMPLATE_NAMES: Record<string, string> = { default: "Classic", "proforma-corporate": "Proforma Corporate" };

/** Every profile on this login: switch, rename, or change its default template and prefix. */
export function ProfilesPanel({ profiles, activeId }: { profiles: ProfileSummary[]; activeId: string | null }) {
  const router = useRouter();
  const [editing, setEditing] = useState<ProfileSummary | null>(null);
  const [adding, setAdding] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  function switchTo(p: ProfileSummary) {
    start(async () => {
      const res = await switchBusinessProfile(p.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(`Switched to ${p.label}. The settings below are now ${p.label}'s.`);
      router.refresh();
    });
  }

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    const f = new FormData(e.currentTarget);
    start(async () => {
      const res = await updateBusinessProfile(editing.id, {
        profile_label: String(f.get("profile_label") ?? ""),
        business_name: String(f.get("business_name") ?? ""),
        default_template_id: String(f.get("default_template_id") ?? "default"),
        invoice_prefix: String(f.get("invoice_prefix") ?? ""),
      });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        toast.error(res.error);
        return;
      }
      setErrors({});
      setEditing(null);
      toast.success("Profile updated");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
        {profiles.map((p) => {
          const active = p.id === activeId;
          return (
            <li key={p.id} data-name="profile-row" className="flex items-center gap-3 bg-surface px-3 py-3">
              <ProfileAvatar profile={p} size={36} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="truncate text-sm font-medium text-ink">{p.label}</span>
                  {active && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">Active</span>}
                  {p.isDefault && <span className="rounded-full border border-border px-2 py-0.5 text-[11px] text-ink-3">Main</span>}
                </p>
                <p className="truncate text-xs text-ink-3">
                  {p.businessName} · {p.invoicePrefix} · {TEMPLATE_NAMES[p.defaultTemplateId] ?? p.defaultTemplateId}
                </p>
              </div>
              {!active && (
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => switchTo(p)}>
                  Switch
                </Button>
              )}
              <Button size="icon-sm" variant="ghost" aria-label={`Edit ${p.label}`} onClick={() => setEditing(p)}>
                <Pencil aria-hidden />
              </Button>
            </li>
          );
        })}
      </ul>
      <div>
        <Button variant="secondary" onClick={() => setAdding(true)}>
          <Plus aria-hidden /> Add new profile
        </Button>
      </div>

      <Dialog
        open={!!editing}
        onOpenChange={(o) => {
          if (!o) {
            setEditing(null);
            setErrors({});
          }
        }}
        title={editing ? `Edit ${editing.label}` : "Edit profile"}
        description="Bank details, address, logo and signature are edited in the sections below while this profile is active."
      >
        {editing && (
          <form key={editing.id} onSubmit={save} className="flex flex-col gap-4" noValidate>
            <Field label="Profile label" htmlFor="ep-label" error={errors.profile_label}>
              <Input id="ep-label" name="profile_label" defaultValue={editing.label} maxLength={60} />
            </Field>
            <Field label="Business name" htmlFor="ep-name" error={errors.business_name}>
              <Input id="ep-name" name="business_name" defaultValue={editing.businessName} maxLength={120} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Default template" htmlFor="ep-template">
                <Select id="ep-template" name="default_template_id" defaultValue={editing.defaultTemplateId}>
                  <option value="default">Classic</option>
                  <option value="proforma-corporate">Proforma Corporate</option>
                  {!TEMPLATE_NAMES[editing.defaultTemplateId] && <option value={editing.defaultTemplateId}>{editing.defaultTemplateId}</option>}
                </Select>
              </Field>
              <Field label="Invoice prefix" htmlFor="ep-prefix" error={errors.invoice_prefix} helper="Unique per profile, up to 8 characters.">
                <Input id="ep-prefix" name="invoice_prefix" defaultValue={editing.invoicePrefix} maxLength={8} className="font-mono uppercase" />
              </Field>
            </div>
            <div className="mt-2 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEditing(null)} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Saving…" : "Save"}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
      <AddProfileDialog open={adding} onOpenChange={setAdding} />
    </div>
  );
}
