/** Pure builder for per-user Text Agent starter prompt chips (zero personal names hardcoded). */

export type TextSuggestion = {
  label: string;
  prompt: string;
};

export type SuggestionClient = {
  id: string;
  name: string;
};

export type SuggestionInvoice = {
  id: string;
  client_id: string | null;
  issue_date: string;
  total_paise: number;
};

export type SuggestionItem = {
  name: string;
  rate_paise: number;
};

export const GENERIC_STARTERS: readonly TextSuggestion[] = [
  { label: "1 day · ₹5,000", prompt: "New invoice, 1 day, ₹5,000" },
  { label: "2 projects · ₹1 lakh · 15 days due", prompt: "2 projects, total ₹1 lakh, 15 days due" },
  { label: "Proforma · 3 videos · ₹10k each", prompt: "Proforma invoice, 3 videos at ₹10k each" },
];

const inrWhole = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const inrDec = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Compact rupee label: 400000 -> "₹4,000", 400050 -> "₹4,000.50". */
function shortRupees(paise: number): string {
  const value = paise / 100;
  return `₹${Number.isInteger(value) ? inrWhole.format(value) : inrDec.format(value)}`;
}

const trimItem = (s: string, max = 28) => {
  const clean = s.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
};

/**
 * Picks up to 3 top clients for the signed-in user (most invoices first, tie-break by most recent issue_date),
 * builds concise one-tap chips from their latest invoice/item, and fills any remaining slots with generic starters.
 */
export function buildTextSuggestions(
  clients: SuggestionClient[],
  invoices: SuggestionInvoice[],
  itemsByInvoice: Record<string, SuggestionItem[]> = {},
): TextSuggestion[] {
  const stats = new Map<string, { count: number; latest: SuggestionInvoice }>();
  for (const inv of invoices) {
    if (!inv.client_id) continue;
    const prev = stats.get(inv.client_id);
    if (!prev) {
      stats.set(inv.client_id, { count: 1, latest: inv });
    } else {
      const newer = inv.issue_date >= prev.latest.issue_date ? inv : prev.latest;
      stats.set(inv.client_id, { count: prev.count + 1, latest: newer });
    }
  }

  const ranked = clients
    .filter((c) => c.name.trim().length > 0)
    .map((c) => ({ client: c, stat: stats.get(c.id) ?? null }))
    .sort((a, b) => {
      const countDiff = (b.stat?.count ?? 0) - (a.stat?.count ?? 0);
      if (countDiff !== 0) return countDiff;
      const dateA = a.stat?.latest.issue_date ?? "";
      const dateB = b.stat?.latest.issue_date ?? "";
      if (dateA !== dateB) return dateB.localeCompare(dateA);
      return a.client.name.localeCompare(b.client.name);
    })
    .slice(0, 3);

  const realChips: TextSuggestion[] = ranked.map(({ client, stat }) => {
    const name = client.name.trim();
    if (!stat) {
      return { label: name, prompt: `Create a new invoice for ${name}` };
    }
    const items = itemsByInvoice[stat.latest.id] ?? [];
    const firstItem = items.find((i) => i.name.trim().length > 0);
    const amountPaise = firstItem && firstItem.rate_paise > 0 ? firstItem.rate_paise : stat.latest.total_paise;
    const amount = amountPaise > 0 ? shortRupees(amountPaise) : null;
    const itemDesc = firstItem ? trimItem(firstItem.name) : null;

    if (itemDesc && amount) {
      return {
        label: `${name} · ${itemDesc} · ${amount}`,
        prompt: `Create a new invoice for ${name}, ${itemDesc}, ${amount}`,
      };
    }
    if (amount) {
      return {
        label: `${name} · ${amount}`,
        prompt: `Create a new invoice for ${name}, ${amount}`,
      };
    }
    if (itemDesc) {
      return {
        label: `${name} · ${itemDesc}`,
        prompt: `Create a new invoice for ${name}, ${itemDesc}`,
      };
    }
    return { label: name, prompt: `Create a new invoice for ${name}` };
  });

  if (realChips.length >= 3) return realChips.slice(0, 3);
  return [...realChips, ...GENERIC_STARTERS.slice(0, 3 - realChips.length)];
}
