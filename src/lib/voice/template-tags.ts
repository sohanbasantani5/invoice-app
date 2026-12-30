/** Spoken ways to name a template: position, name or main colour. Order matches the "All templates" gallery. */
import { ordinalOf, plain } from "./ordinals";

export const TEMPLATE_TAGS: { id: string; name: string; colors: string[] }[] = [
  { id: "default", name: "Classic", colors: ["black and white", "white", "plain", "minimal", "simple"] },
  { id: "rose", name: "Soft Beauty", colors: ["blush", "rose", "light pink", "peach"] },
  { id: "studio", name: "Modern Studio", colors: ["dark", "black", "purple", "violet"] },
  { id: "creative", name: "Minimal Creative", colors: ["orange"] },
  { id: "bakery", name: "Friendly Bakery", colors: ["yellow", "gold", "golden", "cream", "amber", "brown"] },
  { id: "pink_modern", name: "Soft Pink", colors: ["pink", "bright pink", "magenta", "hot pink"] },
  { id: "elegant", name: "Elegant Classic", colors: ["beige", "off white", "stone"] },
  { id: "lime", name: "Editorial Lime", colors: ["lime", "green"] },
  { id: "dynamic", name: "Dynamic Bold", colors: ["red", "maroon", "crimson", "wine"] },
  { id: "proforma-corporate", name: "Proforma Corporate", colors: ["corporate", "grey", "gray", "formal"] },
];

export type TemplateTag = (typeof TEMPLATE_TAGS)[number];

/** The template named by "the yellow one", "3rd template", "soft beauty"; null when none. */
export function matchTemplate(spoken: string): TemplateTag | null {
  const q = plain(spoken)
    .replace(/\b(select|pick|choose|use|apply|switch to|change to|the|a|one|wala|template|design|theme|karo|kar do)\b/g, " ")
    .replace(/\b(colour|color)(ed)?\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!q) return null;
  const n = ordinalOf(q);
  if (n !== null) return (n === -1 ? TEMPLATE_TAGS.at(-1) : TEMPLATE_TAGS[n - 1]) ?? null;
  const byName = TEMPLATE_TAGS.find((t) => t.name.toLowerCase() === q);
  if (byName) return byName;
  return TEMPLATE_TAGS.find((t) => t.colors.includes(q)) ?? null;
}

export function templateLabel(id: string): string {
  const i = TEMPLATE_TAGS.findIndex((t) => t.id === id);
  if (i < 0) return "Template";
  const t = TEMPLATE_TAGS[i];
  return `${t.name} template, number ${i + 1}, ${t.colors.slice(0, 3).join(" ")}`;
}
