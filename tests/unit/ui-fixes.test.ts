import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buttonVariants } from "@/components/ui/button";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

describe("no native confirm popups on invoice actions", () => {
  // The browser's confirm() shows "<site> says…", can't follow the light/dark theme and can't show a
  // loading state. Invoice cancel / payment / status changes use ConfirmDialog instead.
  const files = [
    "src/app/(app)/invoices/invoice-list.tsx",
    "src/components/invoice/status-control.tsx",
    "src/components/invoice/payments-panel.tsx",
    "src/components/invoice/delete-invoices.tsx",
    "src/components/invoice/pay-dialog.tsx",
    "src/components/invoice/invoice-view.tsx",
    "src/components/invoice/quick-preview-dialog.tsx",
  ];

  for (const f of files) {
    it(`${f} has no window.confirm / window.alert`, () => {
      const src = read(f);
      expect(src).not.toMatch(/window\.(confirm|alert)\s*\(/);
      expect(src).not.toMatch(/(^|[^.\w])(confirm|alert)\s*\(/m);
    });
  }

  it("the invoice list wires Cancel invoice to the in-app dialog with the requested copy", () => {
    const src = read("src/app/(app)/invoices/invoice-list.tsx");
    expect(src).toContain("ConfirmDialog");
    expect(src).toContain('title="Cancel invoice?"');
    expect(src).toContain("? It keeps its number and gets a CANCELLED mark.");
    expect(src).toContain('cancelLabel="Keep invoice"');
    expect(src).toContain('confirmLabel="Cancel invoice"');
    expect(src).toContain("pending={cancelPending}");
  });

  it("the status control uses the same dialog for cancel, payment reset and status changes", () => {
    const src = read("src/components/invoice/status-control.tsx");
    expect(src).toContain("ConfirmDialog");
    expect(src).toContain('title: "Cancel invoice?"');
    expect(src).toContain("Cancel ${number}? It keeps its number and gets a CANCELLED mark.");
  });
});

describe("ConfirmDialog", () => {
  const html = async (props: Record<string, unknown>) => {
    const { ConfirmDialog } = await import("@/components/ui/confirm-dialog");
    return renderToStaticMarkup(
      createElement(ConfirmDialog, {
        open: true,
        onOpenChange: () => {},
        title: "Cancel invoice?",
        description: "Cancel INV-1? It keeps its number and gets a CANCELLED mark.",
        confirmLabel: "Cancel invoice",
        cancelLabel: "Keep invoice",
        onConfirm: () => {},
        ...props,
      } as never),
    );
  };

  it("is exported and takes the documented props", () => {
    const src = read("src/components/ui/confirm-dialog.tsx");
    expect(src).toContain("export function ConfirmDialog");
    expect(src).toContain("pending");
  });

  it("disables dismissing while the action runs, so it can't be abandoned half-done", () => {
    const src = read("src/components/ui/confirm-dialog.tsx");
    expect(src).toMatch(/pending \? undefined : onOpenChange/);
    expect((src.match(/disabled=\{pending\}/g) ?? []).length).toBe(2);
  });

  it("renders nothing when closed", async () => {
    expect(await html({ open: false })).not.toContain("Keep invoice");
  });
});

describe("destructive button contrast (dark mode)", () => {
  // White on the dark theme's red (#e07a72) is only 2.92:1, below WCAG AA (4.5:1).
  const lin = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const ratio = (a: string, b: string) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  it("uses dark text on the dark theme's red, white on the light theme's", () => {
    const cls = buttonVariants({ variant: "destructive" });
    expect(cls).toContain("text-white");
    expect(cls).toContain("dark:text-bg");
  });

  it("both theme pairings clear WCAG AA 4.5:1", () => {
    const css = read("src/app/globals.css");
    const token = (block: ":root" | ".dark", name: string) => {
      const start = css.indexOf(`${block} {`);
      const m = css.slice(start).match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
      return m![1];
    };
    expect(ratio("#ffffff", token(":root", "danger"))).toBeGreaterThanOrEqual(4.5); // light: white on red
    expect(ratio(token(".dark", "bg"), token(".dark", "danger"))).toBeGreaterThanOrEqual(4.5); // dark: bg on red
    expect(ratio("#ffffff", token(".dark", "danger"))).toBeLessThan(4.5); // why the dark override exists
  });
});

describe("dashboard chart cannot stretch the page", () => {
  // The chart's screen-reader table is `sr-only` (absolute, ~300px tall). Unless it sits in a positioned,
  // clipped box it adds ~125px of scroll height below the layout, and the sticky sidebar can't reach it.
  const src = read("src/app/(app)/dashboard/monthly-chart.tsx");

  it("wraps the sr-only table in a positioned, clipped, zero-size box", () => {
    expect(src).toMatch(/<div className="relative size-0 overflow-hidden">\s*<table className="sr-only">/);
  });

  it("does not clip the chart wrapper itself (that would cut off the hover tooltips)", () => {
    expect(src).toContain('<div className="mt-2 pt-8">');
    expect(src).not.toMatch(/className="[^"]*mt-2[^"]*overflow-hidden[^"]*"/);
  });

  it("keeps the table in the DOM for screen readers", () => {
    expect(src).toContain("<caption>Amount billed per month</caption>");
  });
});

describe("editor ... menu", () => {
  const src = read("src/components/invoice/editor/invoice-editor.tsx");

  it("Duplicate and Print view save pending edits first and give feedback", () => {
    expect(src).toContain("flushPending");
    expect(src).toMatch(/duplicateInvoice[\s\S]*await flushPending\(\)/);
    expect(src).toMatch(/printInvoice[\s\S]*await flushPending\(\)/);
    expect(src).toContain("Duplicating…");
    expect(src).toContain("Opening print view…");
  });

  it("the flush uses Download's save mode (draft = autosave, no client/library side effects) and survives a skipped autosave", () => {
    const flush = src.slice(src.indexOf("const flushPending"), src.indexOf("const [menuBusy"));
    expect(flush).toContain('status === "draft" ? "autosave" : "save"');
    expect(flush).not.toMatch(/save\("save"\)/); // an unconditional manual save would add clients/items from a click on Print view
    // A skipped autosave (one already running) is waited out and re-checked, not reported as a failure.
    expect(flush).toMatch(/await inflight\.current\.catch/);
    expect(flush).toContain("stable(getValues()) === lastSaved.current");
  });

  it("Duplicate still opens the new draft in the editor", () => {
    expect(src).toContain("router.push(`/invoices/new?from=${id}`)");
  });

  it("Print view opens its tab inside the click, then points it at /invoices/[id]/print", () => {
    const open = src.indexOf('window.open("", "_blank")');
    const flush = src.indexOf("await flushPending()", src.indexOf("const printInvoice"));
    expect(open).toBeGreaterThan(-1);
    expect(flush).toBeGreaterThan(open); // opened before any await, so popup blockers allow it
    expect(src).toContain("win.location.href = url");
    expect(src).toContain("`/invoices/${id}/print`");
  });

  it("Print view falls back to this tab if the browser refuses the window", () => {
    expect(src).toMatch(/else router\.push\(url\)/);
  });

  it("Delete is still in the same menu", () => {
    expect(src).toContain("setDeleting([{ id, number: values.invoice_number");
  });
});
