import { ResetForm } from "./reset-form";

export const metadata = { title: "Set a new password" };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string | string[]; error?: string | string[] }> }) {
  const sp = await searchParams;
  const token = typeof sp.token === "string" ? sp.token.trim() : "";
  // Better Auth sends ?error=INVALID_TOKEN here when the emailed link has expired or was used.
  const linkError = typeof sp.error === "string" ? sp.error : null;
  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <ResetForm token={token} linkError={linkError} />
    </main>
  );
}
