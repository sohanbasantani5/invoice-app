import { LoginForm } from "./login-form";
import { IntroArt } from "./intro-art";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import Link from "next/link";

export const metadata = { title: "Sign in" };

type PageProps = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function LoginPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const rawNext = sp.next;
  const next = typeof rawNext === "string" && rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/dashboard";
  const error = typeof sp.error === "string" ? sp.error.slice(0, 200) : undefined;
  const message = sp.reset === "1"
    ? "Password updated — please sign in."
    : sp.migrated === "1"
      ? "We've upgraded our sign-in system. Please sign in with your email and password to continue."
      : undefined;

  const enableGoogle = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

  return (
    <main className="relative grid min-h-dvh overflow-hidden bg-[#F5F6F8] dark:bg-bg lg:grid-cols-[minmax(0,0.95fr)_minmax(420px,1.05fr)]">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_15%_0%,rgba(186,220,243,0.55),transparent_70%),radial-gradient(50%_45%_at_90%_95%,rgba(196,238,219,0.5),transparent_70%)] dark:opacity-30" />
      <section className="relative flex flex-col px-4 py-8 sm:px-10">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 font-heading text-[0.9375rem] font-semibold tracking-tight">
            <span aria-hidden className="grid size-7 place-items-center rounded-lg bg-accent text-xs text-on-accent">
              ₹
            </span>
            Invoices
          </span>
          <ThemeToggle />
        </div>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="rise-in w-full max-w-md rounded-3xl border border-white/90 bg-white/80 p-6 shadow-[0_8px_32px_rgba(15,23,42,0.06)] backdrop-blur-2xl sm:p-8 dark:border-white/10 dark:bg-white/5">
          <LoginForm next={next} initialError={error} initialMessage={message} enableGoogle={enableGoogle} initialMode={sp.mode === "signup" ? "signup" : "signin"} />
          </div>
        </div>
        <div className="space-y-2 text-center">
          <p className="text-caption">GST-ready invoices for Indian freelancers.</p>
          <p className="text-caption">
            <Link href="/privacy" className="hover:text-accent">Privacy</Link>
            <span className="mx-2">·</span>
            <Link href="/terms" className="hover:text-accent">Terms</Link>
          </p>
        </div>
      </section>
      <section className="relative hidden items-center justify-center p-12 lg:flex">
        <div className="w-full max-w-md rounded-[28px] border border-white/90 bg-white/60 p-6 shadow-[0_8px_32px_rgba(15,23,42,0.06)] backdrop-blur-2xl dark:border-white/10 dark:bg-white/5">
          <IntroArt />
          <p className="mt-8 text-center font-heading text-lg font-medium text-ink-2">
            Bill a repeat client in under a minute.
          </p>
        </div>
      </section>
    </main>
  );
}
