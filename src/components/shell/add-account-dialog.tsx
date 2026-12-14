"use client";

// "+ Add account":
//   A. Create new — a separate login (own email + password, or Google) with its first business
//      profile, linked to this one.
//   B. Sign in to an existing login to link it (email + password, or Google).

import { PasswordInput } from "@/components/ui/password-input";
import { useState, useTransition } from "react";
import { ArrowLeft, Link2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { STATES } from "@/lib/india/states";
import { authClient } from "@/lib/auth/client";
import { startGoogleLink } from "@/lib/actions/account-links";

type Step = "choose" | "account" | "link";

async function post(path: string, body: unknown): Promise<string | null> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(body),
    });
    if (res.ok) return null;
    const j = (await res.json().catch(() => null)) as { message?: string } | null;
    return j?.message || "Something went wrong. Please try again.";
  } catch {
    return "Couldn't reach the server. Check your connection.";
  }
}

function Choice({ icon: Icon, title, text, onClick }: { icon: typeof UserPlus; title: string; text: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-start gap-3 rounded-xl border border-border bg-surface px-3.5 py-3 text-left transition-colors duration-150 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
    >
      <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-2">
        <Icon className="size-4 stroke-[1.75]" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-ink">{title}</span>
        <span className="block text-xs leading-relaxed text-ink-3">{text}</span>
      </span>
    </button>
  );
}

export function AddAccountDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [step, setStep] = useState<Step>("choose");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function close(o: boolean) {
    if (!o) {
      setStep("choose");
      setError(null);
    }
    onOpenChange(o);
  }

  function createAccount(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (String(f.get("password")) !== String(f.get("confirm"))) return setError("The two passwords don't match.");
    setError(null);
    start(async () => {
      const err = await post("/api/auth/account-links/create", {
        email: String(f.get("email") ?? "").trim().toLowerCase(),
        password: String(f.get("password") ?? ""),
        profileLabel: String(f.get("profileLabel") ?? ""),
        businessName: String(f.get("businessName") ?? ""),
        gstin: String(f.get("gstin") ?? "") || undefined,
        stateCode: String(f.get("stateCode") ?? "") || undefined,
        templateId: String(f.get("templateId") ?? "default"),
      });
      if (err) return setError(err);
      toast.success("Account created and linked. Add its bank details, logo and signature here.");
      window.location.assign("/settings?tab=profile");
    });
  }

  function linkExisting(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(null);
    start(async () => {
      const err = await post("/api/auth/account-links/link", {
        email: String(f.get("email") ?? "").trim().toLowerCase(),
        password: String(f.get("password") ?? ""),
      });
      if (err) return setError(err);
      toast.success("Account linked");
      window.location.assign("/dashboard");
    });
  }

  function linkGoogle() {
    setError(null);
    start(async () => {
      const r = await startGoogleLink();
      if (!r.ok) return setError(r.error);
      const { error: socialError } = await authClient.signIn.social({ provider: "google", callbackURL: "/api/account-links/complete" });
      if (socialError) setError(socialError.message || "Couldn't start Google sign-in.");
    });
  }

  const title = step === "account" ? "Create a new account" : step === "link" ? "Link an existing account" : "Add account";
  const description =
    step === "account"
      ? "A separate login with its own email and password, linked to this one so you can switch with one tap."
      : step === "link"
        ? "Sign in to the other account once. After that it shows in your switcher."
        : undefined;

  return (
    <>
      <Dialog open={open} onOpenChange={close} title={title} description={description}>
        {step !== "choose" && (
          <button type="button" onClick={() => (setStep("choose"), setError(null))} className="-mt-2 mb-3 inline-flex items-center gap-1 text-xs text-ink-3 hover:text-ink">
            <ArrowLeft className="size-3.5" aria-hidden /> Back
          </button>
        )}

        {step === "choose" && (
          <div className="flex flex-col gap-2.5">
            <p className="text-[11px] font-medium tracking-[0.12em] text-ink-3 uppercase">Create new</p>
            <Choice
              icon={UserPlus}
              title="New account with its own login"
              text="Own email and password (or Google). The owner can sign in to it directly on any device."
              onClick={() => setStep("account")}
            />
            <p className="mt-2 text-[11px] font-medium tracking-[0.12em] text-ink-3 uppercase">Already has an account</p>
            <Choice icon={Link2} title="Sign in to an existing account" text="Link it with its email and password, or with Google." onClick={() => setStep("link")} />
          </div>
        )}

        {step === "account" && (
          <div className="mb-4 flex flex-col gap-3">
            <Button variant="secondary" onClick={linkGoogle} disabled={pending}>
              Continue with Google
            </Button>
            <p className="text-xs text-ink-3">A new Google account is set up and linked here; then it signs in with Google on any device.</p>
            <div className="flex items-center gap-3 text-xs text-ink-3">
              <span className="h-px flex-1 bg-border" /> or with email and password <span className="h-px flex-1 bg-border" />
            </div>
          </div>
        )}
        {step === "account" && (
          <form onSubmit={createAccount} className="flex flex-col gap-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Email" htmlFor="na-email" badge="required">
                <Input id="na-email" name="email" type="email" autoComplete="off" placeholder="mohan@gmail.com" required />
              </Field>
              <Field label="Profile label" htmlFor="na-label" badge="required">
                <Input id="na-label" name="profileLabel" maxLength={60} placeholder="Mohan Lal" required />
              </Field>
              <Field label="Password" htmlFor="na-pass" helper="At least 8 characters.">
                <PasswordInput id="na-pass" name="password" minLength={8} autoComplete="new-password" required />
              </Field>
              <Field label="Confirm password" htmlFor="na-confirm">
                <PasswordInput id="na-confirm" name="confirm" minLength={8} autoComplete="new-password" required />
              </Field>
            </div>
            <Field label="Business / legal name" htmlFor="na-name" badge="required">
              <Input id="na-name" name="businessName" maxLength={120} required />
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="GSTIN" htmlFor="na-gstin" badge="optional">
                <Input id="na-gstin" name="gstin" maxLength={15} className="font-mono uppercase" />
              </Field>
              <Field label="State" htmlFor="na-state">
                <Select id="na-state" name="stateCode" defaultValue="">
                  <option value="">Select</option>
                  {STATES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Template" htmlFor="na-template">
                <Select id="na-template" name="templateId" defaultValue="default">
                  <option value="default">Classic</option>
                  <option value="proforma-corporate">Proforma Corporate</option>
                </Select>
              </Field>
            </div>
            {error && (
              <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => close(false)} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Creating…" : "Create and switch"}
              </Button>
            </div>
          </form>
        )}

        {step === "link" && (
          <div className="flex flex-col gap-4">
            <form onSubmit={linkExisting} className="flex flex-col gap-4" noValidate>
              <Field label="Email" htmlFor="la-email">
                <Input id="la-email" name="email" type="email" autoComplete="username" required />
              </Field>
              <Field label="Password" htmlFor="la-pass">
                <PasswordInput id="la-pass" name="password" autoComplete="current-password" required />
              </Field>
              {error && (
                <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
                  {error}
                </p>
              )}
              <Button type="submit" disabled={pending}>
                {pending ? "Linking…" : "Sign in and link"}
              </Button>
            </form>
            <div className="flex items-center gap-3 text-xs text-ink-3">
              <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
            </div>
            <Button variant="secondary" onClick={linkGoogle} disabled={pending}>
              Continue with Google
            </Button>
          </div>
        )}
      </Dialog>
    </>
  );
}
