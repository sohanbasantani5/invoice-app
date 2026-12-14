"use client";

import { PasswordInput } from "@/components/ui/password-input";
import { useState } from "react";
import Link from "next/link";
import { authClient } from "@/lib/auth/client";
import type { AuthState } from "../../actions";
import { Field, Input } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { RESET_LINK_EXPIRED as EXPIRED, resetErrorMessage } from "@/lib/auth/reset-errors";


export function ResetForm({ token, linkError = null }: { token: string; linkError?: string | null }) {
  const [state, setState] = useState<AuthState>(linkError || !token ? { error: EXPIRED } : null);
  const [pending, setPending] = useState(false);
  const usable = Boolean(token) && !linkError;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!usable) return;
    const formData = new FormData(e.currentTarget);
    const newPassword = String(formData.get("password") ?? "");
    if (newPassword !== String(formData.get("confirm") ?? "")) {
      setState({ error: "The two passwords don't match." });
      return;
    }
    if (newPassword.length < 8) {
      setState({ error: "Use at least 8 characters." });
      return;
    }
    setState(null);
    setPending(true);
    try {
      const result = await authClient.resetPassword({ newPassword, token });
      // Only leave the page once the server confirms the password was stored.
      if (result.error || !result.data?.status) {
        setState({ error: resetErrorMessage(result.error?.code, result.error?.message) });
        return;
      }
      window.location.assign("/login?reset=1");
    } catch (err: unknown) {
      setState({ error: resetErrorMessage(null, err instanceof Error ? err.message : null) });
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} method="post" className="flex w-full max-w-sm flex-col gap-4">
      <h1 className="text-display">Set a new password</h1>
      <Field label="New password" htmlFor="password" helper="At least 8 characters.">
        <PasswordInput id="password" name="password" minLength={8} required autoComplete="new-password" disabled={!usable} />
      </Field>
      <Field label="Confirm new password" htmlFor="confirm">
        <PasswordInput id="confirm" name="confirm" minLength={8} required autoComplete="new-password" disabled={!usable} />
      </Field>
      {state?.error && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      )}
      {usable ? (
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Saving…" : "Save password"}
        </Button>
      ) : (
        <Link href="/login" className="text-center text-sm text-accent hover:underline">
          Back to sign in
        </Link>
      )}
    </form>
  );
}
