"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/field";
import { ProfileAvatar, switchToLinkedLogin } from "@/components/shell/profile-switcher";
import { AddAccountDialog } from "@/components/shell/add-account-dialog";
import { removeOrDeleteLinkedProfile, switchBusinessProfile, updateBusinessProfile } from "@/lib/actions/business-profiles";
import type { ProfileSummary } from "@/lib/profile/mapping";
import { cn } from "@/lib/utils";

const TEMPLATE_NAMES: Record<string, string> = { default: "Classic", "proforma-corporate": "Proforma Corporate" };

/**
 * Every profile on this login and on linked logins. Any of them can be switched to; profiles on the
 * signed-in login can also be renamed, retemplated or deleted (linked ones after switching to them).
 */
export function ProfilesPanel({
  profiles,
  activeId,
  currentUserId,
}: {
  profiles: ProfileSummary[];
  activeId: string | null;
  currentUserId: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<ProfileSummary | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<ProfileSummary | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  const ownCount = profiles.filter((p) => p.ownerUserId === currentUserId).length;
  const multiLogin = new Set(profiles.map((p) => p.ownerUserId)).size > 1;

  function switchTo(p: ProfileSummary) {
    start(async () => {
      // Same paths as the top-left switcher: a linked login switches the signed-in account too.
      if (p.ownerUserId && p.ownerUserId !== currentUserId) {
        const err = await switchToLinkedLogin(p.ownerUserId, p.id);
        if (err) return void toast.error(err);
        window.location.assign("/settings?tab=profile");
        return;
      }
      const res = await switchBusinessProfile(p.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(`Switched to ${p.label}. The settings below are now ${p.label}'s.`);
      router.refresh();
    });
  }

  const fallbackLabel = (doomed: ProfileSummary) => {
    const same = profiles.filter((p) => p.id !== doomed.id && p.ownerUserId === doomed.ownerUserId);
    return (same.find((p) => p.isDefault) ?? same[0])?.label ?? "another profile";
  };

  /** What Delete does to this row: delete a profile of this login, or unlink another login (or this one). */
  const removalKind = (p: ProfileSummary): "delete" | "unlink-other" | "unlink-self" =>
    p.ownerUserId !== currentUserId ? "unlink-other" : ownCount > 1 ? "delete" : "unlink-self";
  const otherLogin = profiles.find((x) => x.ownerUserId !== currentUserId);

  function remove() {
    if (!removing) return;
    const doomed = removing;
    const kind = removalKind(doomed);
    start(async () => {
      if (kind === "unlink-self") {
        // This login has no other profile: move to another linked login, which then unlinks this one.
        if (!otherLogin) return void toast.error("You must keep at least one profile.");
        const err = await switchToLinkedLogin(otherLogin.ownerUserId, otherLogin.id);
        if (err) return void toast.error(err);
      }
      const res = await removeOrDeleteLinkedProfile(doomed.id);
      if (!res.ok) return void toast.error(res.error);
      setRemoving(null);
      setConfirmText("");
      if (res.mode === "deleted") {
        toast.success(`Deleted ${doomed.label}. Its invoices, clients and items moved to ${fallbackLabel(doomed)}.`);
        router.refresh();
        return;
      }
      toast.success(`${doomed.ownerEmail ?? doomed.label} was unlinked. It can still sign in on its own.`);
      if (kind === "unlink-self") window.location.assign("/settings?tab=profile");
      else router.refresh();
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
          const own = p.ownerUserId === currentUserId;
          return (
            <li key={p.id} data-name="profile-row" className="flex items-center gap-3 bg-surface px-3 py-3">
              <ProfileAvatar profile={p} size={36} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="truncate text-sm font-medium text-ink">{p.label}</span>
                  {active && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">Active</span>}
                  {p.isDefault && <span className="rounded-full border border-border px-2 py-0.5 text-[11px] text-ink-3">Main</span>}
                  {multiLogin && p.ownerEmail && (
                    <span
                      title={p.ownerEmail}
                      className={cn(
                        "max-w-full truncate rounded-full border px-2 py-0.5 text-[11px]",
                        own ? "border-accent/30 text-accent" : "border-border text-ink-3",
                      )}
                    >
                      {p.ownerEmail}
                    </span>
                  )}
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
              {own && (
                <Button size="icon-sm" variant="ghost" aria-label={`Edit ${p.label}`} onClick={() => setEditing(p)}>
                  <Pencil aria-hidden />
                </Button>
              )}
              {profiles.length > 1 && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="hover:text-danger"
                  aria-label={removalKind(p) === "delete" ? `Delete ${p.label}` : `Unlink ${p.label}`}
                  onClick={() => {
                    setConfirmText("");
                    setRemoving(p);
                  }}
                >
                  <Trash2 aria-hidden />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <div>
        <Button variant="secondary" onClick={() => setAdding(true)}>
          <Plus aria-hidden /> Add account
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
      <Dialog
        open={!!removing}
        onOpenChange={(o) => {
          if (!o) setRemoving(null);
        }}
        title={
          removing
            ? removalKind(removing) === "delete"
              ? `Delete ${removing.label}?`
              : `Unlink ${removing.ownerEmail ?? removing.label}?`
            : "Delete profile?"
        }
        description={
          removing
            ? removalKind(removing) === "delete"
              ? `Its invoices, clients and items are kept and moved to ${fallbackLabel(removing)}. Its own logo, signature, bank details and numbering settings are removed.`
              : "It leaves this switcher. Nothing is deleted: that account keeps its login, profiles, invoices and clients, and can still sign in on its own." +
                (removalKind(removing) === "unlink-self" ? ` You'll be switched to ${otherLogin?.ownerEmail ?? "your other account"}.` : "")
            : undefined
        }
      >
        {removing && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (confirmText.trim() === removing.label) remove();
            }}
            className="flex flex-col gap-4"
          >
            <Field label={`Type ${removing.label} to confirm`} htmlFor="dp-confirm">
              <Input id="dp-confirm" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setRemoving(null)} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={pending || confirmText.trim() !== removing.label}>
                {pending ? "Working…" : removalKind(removing) === "delete" ? "Delete profile" : "Unlink account"}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
      <AddAccountDialog open={adding} onOpenChange={setAdding} />
    </div>
  );
}
