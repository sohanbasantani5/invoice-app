import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, BadgeCheck, FileText, IndianRupee, Users } from "lucide-react";
import { getUser } from "@/lib/auth/server";

export const metadata = {
  title: "Invoices — GST-ready invoicing for Indian freelancers and agencies",
  description: "GST tax invoices, Proforma invoices and multiple business accounts, with PDF and email in one click.",
};

/** Signed-in visitors go straight to their dashboard (unless ?preview=landing); everyone else sees the landing page. */
export default async function Home({ searchParams }: { searchParams: Promise<{ preview?: string | string[] }> }) {
  // ?preview=landing shows this page even when signed in.
  const { preview } = await searchParams;
  const { user } = await getUser().catch(() => ({ user: null }));
  if (user && preview !== "landing") redirect("/dashboard");
  return <Landing />;
}

const FEATURES = [
  { icon: BadgeCheck, title: "GST done right", text: "CGST, SGST or IGST worked out from the place of supply. Reverse charge, TDS and round-off included." },
  { icon: FileText, title: "Proforma in one tap", text: "Proforma Corporate template with PI numbers, reference dates and per-invoice overrides." },
  { icon: Users, title: "Every business, one sign-in", text: "Link separate accounts and switch between them like Instagram. Each keeps its own numbering." },
  { icon: IndianRupee, title: "Know who has paid", text: "Part payments, TDS withheld and balances tracked automatically, with gentle overdue reminders." },
];

function Landing() {
  return (
    <div className="relative min-h-dvh overflow-x-clip bg-bg text-ink">
      {/* Calm sky-to-stone atmosphere */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[880px] bg-[radial-gradient(120%_70%_at_50%_0%,#dbe9f1_0%,#e9efe9_38%,rgba(247,246,242,0)_78%)] dark:bg-[radial-gradient(120%_70%_at_50%_0%,#18242a_0%,#151a18_40%,rgba(17,18,20,0)_78%)]" />

      {/* Floating frosted navbar */}
      <header className="sticky top-4 z-40 px-4">
        <nav aria-label="Main" className="glass mx-auto flex h-14 max-w-5xl items-center gap-2 rounded-full pr-2 pl-4 shadow-[0_8px_24px_rgba(17,24,21,0.06)]">
          <Link href="/" className="flex items-center gap-2 font-heading text-[0.9375rem] font-semibold tracking-tight">
            <Image src="/brand-icon.png" alt="" width={26} height={26} className="size-[26px] object-contain" />
            Invoices
          </Link>
          <div className="ml-6 hidden items-center gap-1 text-sm text-ink-2 sm:flex">
            <a href="#features" className="rounded-full px-3 py-1.5 hover:bg-ink/[0.04] hover:text-ink">
              Features
            </a>
            <a href="#templates" className="rounded-full px-3 py-1.5 hover:bg-ink/[0.04] hover:text-ink">
              Templates
            </a>
          </div>
          <div className="ml-auto flex items-center gap-1">
            <Link href="/login" className="rounded-full px-3.5 py-2 text-sm text-ink-2 hover:text-ink">
              Sign in
            </Link>
            <Link href="/login?mode=signup" className="press inline-flex h-10 items-center rounded-full bg-ink px-4 text-sm font-medium text-bg hover:bg-ink/90">
              Get Started
            </Link>
          </div>
        </nav>
      </header>

      <main className="relative">
        {/* Hero */}
        <section className="mx-auto max-w-4xl px-4 pt-20 text-center sm:pt-28">
          <p className="rise-in mx-auto inline-flex items-center gap-2 rounded-full border border-black/[0.06] bg-white/70 px-3 py-1 text-xs text-ink-2 backdrop-blur dark:border-white/10 dark:bg-white/5">
            <span className="rounded-full bg-lime px-1.5 py-px text-[10px] font-semibold text-on-lime">NEW</span>
            Built for Indian freelancers, studios and agencies
          </p>
          <h1
            className="rise-in mx-auto mt-6 max-w-3xl font-heading text-[2.75rem] leading-[1.02] font-semibold tracking-[-0.035em] sm:text-[4.25rem]"
            style={{ ["--i" as string]: 1 }}
          >
            Invoicing that feels effortless.
          </h1>
          <p className="rise-in mx-auto mt-5 max-w-xl text-[1.0625rem] leading-relaxed text-ink-2" style={{ ["--i" as string]: 2 }}>
            GST tax invoices, Proforma invoices and every business you run under one sign-in. Download a clean PDF or email it in a click.
          </p>
          <div className="rise-in mt-8 flex flex-wrap items-center justify-center gap-3" style={{ ["--i" as string]: 3 }}>
            <Link href="/login?mode=signup" className="press inline-flex h-12 items-center gap-2 rounded-full bg-ink px-6 text-[0.9375rem] font-medium text-bg hover:bg-ink/90">
              Start Free <ArrowRight className="size-4" aria-hidden />
            </Link>
            <Link href="/login" className="press inline-flex h-12 items-center rounded-full border border-border bg-surface/70 px-6 text-[0.9375rem] text-ink-2 hover:text-ink">
              Sign in
            </Link>
          </div>
        </section>

        {/* Product showcase */}
        <section id="templates" aria-label="Product preview" className="rise-in mx-auto mt-16 max-w-5xl scroll-mt-24 px-4 sm:mt-20" style={{ ["--i" as string]: 4 }}>
          <div className="rounded-[28px] border border-black/[0.06] bg-white/60 p-2 shadow-[0_2px_4px_rgba(17,24,21,0.04),0_32px_80px_rgba(17,24,21,0.12)] backdrop-blur dark:border-white/10 dark:bg-white/5">
            <div className="grid gap-2 overflow-hidden rounded-[22px] bg-bg md:grid-cols-[1.1fr_0.9fr]">
              <ShowcaseDashboard />
              <ShowcaseProforma />
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="mx-auto max-w-5xl scroll-mt-24 px-4 py-24">
          <h2 className="max-w-lg font-heading text-[2rem] leading-tight font-semibold tracking-[-0.025em]">Everything an Indian invoice needs. Nothing it doesn&apos;t.</h2>
          <div className="mt-10 grid gap-3 sm:grid-cols-2">
            {FEATURES.map((f) => (
              <div key={f.title} className="lift rounded-2xl border border-border bg-surface p-5">
                <span className="grid size-9 place-items-center rounded-full bg-accent-soft text-accent">
                  <f.icon className="size-4 stroke-[1.75]" aria-hidden />
                </span>
                <h3 className="mt-4 font-heading text-[1.0625rem] font-semibold tracking-tight">{f.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-2">{f.text}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-4 px-4 py-6 text-sm text-ink-3">
          <span>© {new Date().getFullYear()} Invoices</span>
          <Link href="/privacy" className="hover:text-ink">
            Privacy
          </Link>
          <Link href="/terms" className="hover:text-ink">
            Terms
          </Link>
        </div>
      </footer>
    </div>
  );
}

/** Static illustration of the dashboard (sample numbers). */
function ShowcaseDashboard() {
  const stats = [
    ["Invoiced this FY", "₹4,82,500"],
    ["Received", "₹3,61,000"],
    ["Outstanding", "₹1,21,500"],
  ];
  const bars = [38, 52, 44, 66, 58, 80, 72, 90];
  return (
    <div className="p-5" aria-hidden>
      <div className="flex items-center gap-2">
        <span className="grid size-7 place-items-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent">TE</span>
        <span className="text-sm font-semibold">TOBC Entertainment</span>
        <span className="ml-auto rounded-full bg-lime px-2 py-0.5 text-[10px] font-semibold text-on-lime">FY 2026-27</span>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2">
        {stats.map(([l, v]) => (
          <div key={l} className="rounded-xl border border-border bg-surface p-2.5">
            <p className="text-[10px] text-ink-3">{l}</p>
            <p className="mt-1 font-mono text-[13px] font-medium tracking-tight">{v}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 rounded-xl border border-border bg-surface p-3">
        <p className="text-[11px] font-medium text-ink-2">Billed per month</p>
        <div className="mt-3 flex h-24 items-end gap-1.5">
          {bars.map((h, i) => (
            <span key={i} className={i === bars.length - 1 ? "flex-1 rounded-t bg-accent" : "flex-1 rounded-t bg-accent/20"} style={{ height: `${h}%` }} />
          ))}
        </div>
      </div>
      <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-surface text-[12px]">
        {[
          ["People Group", "INV/2026-27/020", "Paid"],
          ["Shaadi.com", "PI-26-27/018", "Proforma"],
        ].map(([c, n, s]) => (
          <li key={n} className="flex items-center gap-2 px-3 py-2">
            <span className="min-w-0 flex-1 truncate font-medium">{c}</span>
            <span className="font-mono text-ink-3">{n}</span>
            <span className={s === "Paid" ? "rounded-full bg-accent-soft px-2 py-px text-accent" : "rounded-full bg-surface-2 px-2 py-px text-ink-2"}>{s}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Static illustration of a Proforma Corporate invoice (sample content). */
function ShowcaseProforma() {
  return (
    <div className="flex items-center justify-center bg-surface-2 p-5" aria-hidden>
      <div className="w-full max-w-[320px] rotate-[1.2deg] rounded-md bg-white p-4 text-[#0F172A] shadow-[0_12px_32px_rgba(17,24,21,0.14)]">
        <p className="text-center text-[11px] font-bold tracking-wide text-[#1B365D]">PROFORMA INVOICE</p>
        <p className="text-center text-[7px] text-[#475569]">For payment processing only — not a Tax Invoice</p>
        <div className="mt-3 grid grid-cols-3 border border-[#CBD5E1] text-[7px]">
          {["SUPPLIER", "BILL TO", "DETAILS"].map((h) => (
            <p key={h} className="border-r border-[#CBD5E1] bg-[#E8EEF5] px-1.5 py-1 font-bold text-[#1B365D] last:border-r-0">
              {h}
            </p>
          ))}
          <p className="border-r border-t border-[#CBD5E1] px-1.5 py-1.5">TOBC ENTERTAINMENT (OPC) PVT LTD</p>
          <p className="border-r border-t border-[#CBD5E1] px-1.5 py-1.5">PEOPLE GROUP</p>
          <p className="border-t border-[#CBD5E1] px-1.5 py-1.5 font-mono">PI-26-27/018</p>
        </div>
        <div className="mt-2 border border-[#CBD5E1] text-[7px]">
          <div className="flex bg-[#1B365D] px-1.5 py-1 font-semibold text-white">
            <span className="flex-1">Description</span>
            <span>Total</span>
          </div>
          <div className="flex px-1.5 py-1.5">
            <span className="flex-1">Production service</span>
            <span className="font-mono">40,000.00</span>
          </div>
          <div className="flex border-t border-[#CBD5E1] px-1.5 py-1 text-[#475569]">
            <span className="flex-1">CGST 9% + SGST 9%</span>
            <span className="font-mono">7,200.00</span>
          </div>
          <div className="flex border-t border-[#CBD5E1] bg-[#E8EEF5] px-1.5 py-1 font-bold">
            <span className="flex-1">Total Proforma Amount</span>
            <span className="font-mono">47,200.00</span>
          </div>
        </div>
        <div className="mt-4 flex justify-end">
          <div className="text-center text-[7px]">
            <p className="font-[cursive] text-[13px] leading-none text-[#1B365D]">Sohan</p>
            <p className="mt-1 font-bold">DIRECTOR</p>
            <p className="text-[#475569]">Authorised Signatory</p>
          </div>
        </div>
      </div>
    </div>
  );
}
