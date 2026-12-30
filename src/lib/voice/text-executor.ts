/**
 * Executes a normalized TextPlan step by step against the live invoice editor DOM,
 * driving the shared AgentCursor at 2x speed and respecting AbortSignal throughout.
 */
import { TEMPLATES } from "@/components/invoice/templates/registry";
import { cursor } from "./cursor-store";
import { clippedByParent, setNativeValue } from "./dom-executor";
import { matchClient } from "./editor-actions";
import { visualTarget } from "./screen-scanner";
import { BILL_TO_EXPAND_EVENT } from "./section-events";
import type { TextPlan } from "./text-plan";
import { emitVoiceAction } from "./voice-bus";

export type StepProgress = (current: number, total: number, label: string) => void;

export type TextPlanStep =
  | { kind: "navigate"; label: string }
  | { kind: "client"; label: string; name: string }
  | { kind: "proforma"; label: string; value: boolean }
  | { kind: "template"; label: string; template: string }
  | { kind: "due"; label: string; days: number }
  | { kind: "item"; label: string; index: number; description: string; qty: number; unit: string; rate: number }
  | { kind: "notes"; label: string; notes: string }
  | { kind: "roundOff"; label: string; value: boolean }
  | { kind: "showEmail"; label: string; value: boolean };

/** Pure step builder so UI progress counts and tests match the exact execution plan. */
export function buildTextPlanSteps(plan: TextPlan, currentPath: string): TextPlanStep[] {
  const steps: TextPlanStep[] = [];
  if (plan.intent === "create_invoice" && currentPath !== "/invoices/new") {
    steps.push({ kind: "navigate", label: "Opening new invoice…" });
  }
  if (plan.clientName) {
    steps.push({ kind: "client", label: `Selecting ${plan.clientName}…`, name: plan.clientName });
  }
  if (plan.proforma !== null) {
    steps.push({ kind: "proforma", label: plan.proforma ? "Switching to Proforma…" : "Turning off Proforma…", value: plan.proforma });
  }
  if (plan.proforma !== true && plan.template) {
    steps.push({ kind: "template", label: `Setting template ${plan.template}…`, template: plan.template });
  }
  if (plan.dueDays !== null) {
    steps.push({ kind: "due", label: plan.dueDays === 0 ? "Setting due on receipt…" : `Setting due in ${plan.dueDays} days…`, days: plan.dueDays });
  }
  plan.items.forEach((item, index) => {
    steps.push({
      kind: "item",
      label: `Adding ${item.description}…`,
      index,
      description: item.description,
      qty: item.qty,
      unit: item.unit,
      rate: item.rate,
    });
  });
  if (plan.notes !== null) {
    steps.push({ kind: "notes", label: "Writing notes…", notes: plan.notes });
  }
  if (plan.roundOff !== null) {
    steps.push({ kind: "roundOff", label: plan.roundOff ? "Enabling round-off…" : "Disabling round-off…", value: plan.roundOff });
  }
  if (plan.showEmail !== null) {
    steps.push({ kind: "showEmail", label: plan.showEmail ? "Showing client email…" : "Hiding client email…", value: plan.showEmail });
  }
  return steps;
}

/** Resolve a requested template name to a registry template ID. */
export function resolveTemplateId(name: string): string | null {
  const q = name.trim().toLowerCase();
  if (!q) return null;
  const exact = TEMPLATES.find((t) => t.id.toLowerCase() === q || t.name.toLowerCase() === q);
  if (exact) return exact.id;
  const partial = TEMPLATES.find((t) => t.name.toLowerCase().includes(q) || t.id.toLowerCase().includes(q));
  return partial?.id ?? null;
}

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new DOMException("Aborted", "AbortError"));
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function waitFor<T>(fn: () => T | null | undefined, signal: AbortSignal, timeoutMs = 6000): Promise<T | null> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    const found = fn();
    if (found) return found;
    await abortableSleep(80, signal);
  }
  return null;
}

/** 2x-speed cursor glide (240ms glide + 60ms tap). */
async function fastPointAt(el: HTMLElement, message: string, signal: AbortSignal) {
  const target = visualTarget(el);
  const r = target.getBoundingClientRect();
  if (r.top < 60 || r.bottom > window.innerHeight - 20 || clippedByParent(target, r)) {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
    await abortableSleep(reduce ? 0 : 180, signal);
  }
  cursor.moveTo(target.getBoundingClientRect(), message, { label: "Agent", fast: true });
  await abortableSleep(250, signal);
  cursor.tap();
  await abortableSleep(60, signal);
}

function findSwitchByLabel(pattern: RegExp): HTMLInputElement | null {
  const inputs = [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"], [role="switch"]')];
  for (const el of inputs) {
    const label = el.closest("label")?.textContent ?? el.getAttribute("aria-label") ?? "";
    if (pattern.test(label)) return el;
  }
  return null;
}

function findAddItemButton(): HTMLButtonElement | null {
  return [...document.querySelectorAll<HTMLButtonElement>("main button")].find((b) => /\badd (another )?(line|item)\b/i.test((b.textContent ?? "").trim()) && !b.disabled) ?? null;
}

function matchUnitValue(select: HTMLSelectElement, wanted: string): string | null {
  const q = wanted.trim().toLowerCase();
  if (!q) return null;
  const opts = [...select.options];
  const exact = opts.find((o) => o.value.toLowerCase() === q || o.textContent?.trim().toLowerCase() === q);
  if (exact) return exact.value;
  const stem = q.replace(/s$/, "");
  const fuzzy = opts.find((o) => {
    const v = o.value.toLowerCase();
    return v.replace(/s$/, "") === stem || v.startsWith(stem) || stem.startsWith(v.replace(/s$/, ""));
  });
  return fuzzy?.value ?? null;
}

export async function executeTextPlan(
  plan: TextPlan,
  opts: {
    currentPath: string;
    push: (path: string) => void;
    signal: AbortSignal;
    onStep: StepProgress;
  },
): Promise<string> {
  const { signal, onStep } = opts;
  const steps = buildTextPlanSteps(plan, opts.currentPath);
  if (steps.length === 0) return "Nothing to change";

  const total = steps.length;
  try {
    for (let s = 0; s < steps.length; s++) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      const step = steps[s];
      onStep(s + 1, total, step.label);

      switch (step.kind) {
        case "navigate": {
          opts.push("/invoices/new");
          await waitFor(() => document.querySelector("#line-0-name"), signal, 8000);
          await abortableSleep(120, signal);
          break;
        }
        case "client": {
          const pills = [...document.querySelectorAll<HTMLButtonElement>("[data-voice-client-pill]")];
          const entries = pills.map((el) => ({ name: el.getAttribute("data-voice-client-name") ?? "", el })).filter((p) => p.name);
          const matched = matchClient(entries, step.name);
          if (matched) {
            await fastPointAt(matched.el, `Selecting ${matched.name}`, signal);
            matched.el.click();
            await abortableSleep(80, signal);
          } else {
            document.dispatchEvent(new Event(BILL_TO_EXPAND_EVENT));
            const input = await waitFor(() => document.getElementById("buyer-name") as HTMLInputElement | null, signal, 2500);
            if (input) {
              await fastPointAt(input, `Client → ${step.name}`, signal);
              setNativeValue(input, step.name);
            } else {
              emitVoiceAction({ type: "set_client", name: step.name, custom: true });
            }
          }
          break;
        }
        case "proforma": {
          const target = document.getElementById("doc_type") ?? document.querySelector<HTMLElement>("main");
          if (target) await fastPointAt(target, step.label, signal);
          emitVoiceAction({ type: "toggle_proforma", value: step.value });
          await abortableSleep(80, signal);
          break;
        }
        case "template": {
          const id = resolveTemplateId(step.template);
          if (id) {
            const btn = document.querySelector<HTMLElement>(`[data-template-id="${id}"]`) ?? document.querySelector<HTMLElement>("main");
            if (btn) await fastPointAt(btn, step.label, signal);
            emitVoiceAction({ type: "set_template", id });
            await abortableSleep(80, signal);
          }
          break;
        }
        case "due": {
          const dueEl = document.getElementById("due_date");
          if (dueEl) await fastPointAt(dueEl, step.label, signal);
          emitVoiceAction({ type: "set_due", days: step.days });
          await abortableSleep(80, signal);
          break;
        }
        case "item": {
          let nameEl = document.getElementById(`line-${step.index}-name`) as HTMLInputElement | null;
          if (!nameEl) {
            const addBtn = findAddItemButton();
            if (addBtn) {
              await fastPointAt(addBtn, "Adding line row", signal);
              addBtn.click();
              nameEl = await waitFor(() => document.getElementById(`line-${step.index}-name`) as HTMLInputElement | null, signal, 2500);
            }
          }
          if (nameEl) {
            await fastPointAt(nameEl, `Item ${step.index + 1} → ${step.description}`, signal);
            setNativeValue(nameEl, step.description);
          }
          const qtyEl = document.getElementById(`line-${step.index}-qty`) as HTMLInputElement | null;
          if (qtyEl) {
            await fastPointAt(qtyEl, `Qty → ${step.qty}`, signal);
            setNativeValue(qtyEl, String(step.qty));
          }
          const unitEl = document.getElementById(`line-${step.index}-unit`) as HTMLSelectElement | null;
          if (unitEl) {
            const unitVal = matchUnitValue(unitEl, step.unit);
            if (unitVal && unitEl.value !== unitVal) {
              await fastPointAt(unitEl, `Unit → ${unitVal}`, signal);
              setNativeValue(unitEl, unitVal);
            }
          }
          const rateEl = document.getElementById(`line-${step.index}-rate`) as HTMLInputElement | null;
          if (rateEl && step.rate > 0) {
            await fastPointAt(rateEl, `Rate → ₹${step.rate}`, signal);
            setNativeValue(rateEl, String(step.rate));
          }
          break;
        }
        case "notes": {
          const notesEl = document.getElementById("notes") as HTMLTextAreaElement | null;
          if (notesEl) {
            await fastPointAt(notesEl, "Writing notes", signal);
            setNativeValue(notesEl, step.notes);
          }
          break;
        }
        case "roundOff": {
          const sw = findSwitchByLabel(/round off/i);
          if (sw) {
            await fastPointAt(sw, step.label, signal);
            if (sw.checked !== step.value) sw.click();
          }
          break;
        }
        case "showEmail": {
          document.dispatchEvent(new Event(BILL_TO_EXPAND_EVENT));
          const sw = await waitFor(() => findSwitchByLabel(/show email/i), signal, 2500);
          if (sw) {
            await fastPointAt(sw, step.label, signal);
            if (sw.checked !== step.value) sw.click();
          }
          break;
        }
      }
    }
    cursor.done("Invoice ready — review & save");
    return "Done — review before saving";
  } catch (err) {
    cursor.hide();
    if (err instanceof DOMException && err.name === "AbortError") {
      return "Stopped";
    }
    throw err;
  }
}
