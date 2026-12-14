// Plain-language messages for the password reset form.

export const RESET_LINK_EXPIRED = "This reset link has expired or was already used. Request a new one from the sign-in page.";

export function resetErrorMessage(code: string | null | undefined, message: string | null | undefined): string {
  const c = (code ?? "").toUpperCase();
  const m = (message ?? "").toLowerCase();
  if (c === "INVALID_TOKEN" || m.includes("invalid token") || m.includes("expired")) return RESET_LINK_EXPIRED;
  if (c === "PASSWORD_TOO_SHORT") return "Use at least 8 characters.";
  if (c === "PASSWORD_TOO_LONG") return "Use at most 128 characters.";
  return message || "Could not reset password. Try requesting a new link.";
}
