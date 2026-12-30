/** Common commands understood instantly in the browser, without spending an intent request. Pure. */
import { parseCommand, type VoiceAction } from "./command-parser";
import { ORDINAL_PATTERN, ordinalOf, plain } from "./ordinals";
import { ALL_AVATAR_WORDS, matchAvatar } from "./avatar-match";
import { FIELDS, isLabelOnlyValue, type FieldKey } from "./fields";
import { matchTemplate } from "./template-tags";

export type PanelId = "payment" | "tax" | "notes" | "ship" | "templates";

export type LocalCommand =
  | { kind: "actions"; actions: VoiceAction[] }
  | { kind: "close" }
  | { kind: "cancel" }
  | { kind: "ordinal"; n: number; noun: "template" | "option" | null }
  | { kind: "template"; id: string }
  | { kind: "panel"; panel: PanelId; open: boolean }
  | { kind: "switch"; name: string | null; on: boolean }
  | { kind: "addItem" }
  | { kind: "title"; value: string; row: number | null }
  | { kind: "row"; verb: "view" | "open" | "edit" | "duplicate" | "more"; position: number | null; ref: string | null }
  | { kind: "more" }
  | { kind: "docTypes" }
  | { kind: "ambiguousInvoice" }
  | { kind: "duration" }
  | { kind: "scrollMore"; dir: "up" | "down" }
  | { kind: "clientName"; value: string }
  | { kind: "clientPicker" }
  | { kind: "avatar"; query: string; bare: boolean }
  | { kind: "upload"; what: "logo" | "signature" }
  | { kind: "rowDownload"; position: number | null; ref: string | null }
  | { kind: "clientDetails" }
  | { kind: "allClients" }
  | { kind: "field"; field: FieldKey; value: string | null }
  | { kind: "relSwitch"; dir: 1 | -1; on: boolean | null };

const PANEL_WORDS: Record<PanelId, string[]> = {
  payment: ["bank", "upi", "signature"],
  tax: ["tax", "round", "off", "roundoff"],
  notes: ["notes", "note", "terms"],
  ship: ["different", "delivery", "address", "shipping", "ship"],
  templates: ["all", "templates", "template", "gallery"],
};
const PANEL_FILLER = new Set(["the", "section", "panel", "tab", "and", "a", "popup", "list", "karo", "kar", "do"]);

function panelNamed(words: string[]): PanelId | null {
  const rest = words.filter((w) => !PANEL_FILLER.has(w));
  if (!rest.length) return null;
  // "tax round off" is one panel; a lone "off" or "all" is not a name.
  if (rest.every((w) => ["off", "all", "round", "different", "address"].includes(w))) return null;
  return (Object.keys(PANEL_WORDS) as PanelId[]).find((id) => rest.every((w) => PANEL_WORDS[id].includes(w))) ?? null;
}

const action = (a: VoiceAction): LocalCommand => ({ kind: "actions", actions: [a] });

export function routeLocal(spoken: string): LocalCommand | null {
  const s = plain(spoken);
  if (!s) return null;

  // "more" keeps scrolling; it never means a theme or anything else.
  if (/^(more|a bit more|a little more|little bit more|bit more|little more|scroll more|keep scrolling|down more)$/.test(s)) return { kind: "scrollMore", dir: "down" };
  if (/^(more up|up more|scroll up more|a bit more up)$/.test(s)) return { kind: "scrollMore", dir: "up" };

  // The toggle next to the last one: "turn off the toggle below", "next toggle", "the one above".
  const rel = /^(turn on|turn off|switch on|switch off|enable|disable|toggle|flip)(?: the)?(?: (?:toggle|switch|one|checkbox))?(?: (below|next|above|previous|following|upper))(?: one)?(?: (on|off))?$/.exec(s) ?? /^(?:the )?(?:(?:toggle|switch|one) )?(below|next|above|previous)(?: toggle| switch| one)?(?: (on|off))?$/.exec(s);
  if (rel) {
    const verbFirst = /^(turn|switch|enable|disable|toggle|flip)/.test(s);
    const word = verbFirst ? rel[2] : rel[1];
    const say = verbFirst ? (rel[3] ?? (/(turn off|switch off|disable)/.test(rel[1]) ? "off" : /(turn on|switch on|enable)/.test(rel[1]) ? "on" : null)) : (rel[2] ?? null);
    return { kind: "relSwitch", dir: /above|previous|upper/.test(word) ? -1 : 1, on: say === null ? null : say === "on" };
  }

  // Client section: details, the all-clients list, and named dropdowns (never the client's name).
  if (/^(?:(?:change|edit|update)(?: the)? client (?:details|info|information)|edit(?: the)? client)$/.test(s)) return { kind: "clientDetails" };
  if (/^(?:show |open |see )?(?:me )?(?:the )?all (?:my )?(?:saved )?clients(?: list)?$/.test(s)) return { kind: "allClients" };
  const names = FIELDS.flatMap((f) => f.names).sort((a, b) => b.length - a.length).join("|");
  const field = new RegExp(`^(?:(?:change|select|choose|set|edit|open|show|update|pick)(?: the| a| my)? )?(${names})(?:(?: to| as| is)? (.+))?$`).exec(s);
  if (field) {
    const def = FIELDS.find((f) => f.names.includes(field[1]))!;
    const value = field[2]?.trim() || null;
    // Typing into plain fields is left to the brain; dropdowns can be chosen or opened right here.
    if (def.kind === "select" || !value) return { kind: "field", field: def.key, value };
  }

  // Typing a name of your own, or picking a saved client.
  const named = /^(?:write|type|put|enter|set|change|update)(?: the)? (?:client|customer|company|bill to)(?: name)?(?: to| as| is)? (.+)$/i.exec(spoken.trim().replace(/[.!?।]+$/, ""));
  if (named && !/^(name|details|info|from .*)$/i.test(named[1].trim()) && !isLabelOnlyValue(named[1])) {
    const words = named[1].replace(/\s+(please|karo|kar do)$/i, "").trim().split(/\s+/);
    return { kind: "clientName", value: words.map((w) => (w === w.toLowerCase() ? w[0].toUpperCase() + w.slice(1) : w)).join(" ") };
  }
  if (/^(?:select|choose|pick|change|show|open)(?: me)?(?: the| a| my| all)?(?: saved)? (?:clients?|customers?)(?: list)?$/.test(s) && !/^open clients?$/.test(s)) return { kind: "clientPicker" };

  // Avatars (Settings > Profile): by position or colour.
  const avatar = /^(?:select |pick |choose |use |set )?(?:the )?(.+?) avatar$/.exec(s) ?? /^(?:select |pick |choose |use |set )?(?:the )?avatar (.+)$/.exec(s);
  if (avatar && matchAvatar(avatar[1]).kind !== "none") return { kind: "avatar", query: avatar[1], bare: false };
  const bare = /^(?:select|pick|choose|use) the (.+)$/.exec(s);
  if (bare && ALL_AVATAR_WORDS.includes(bare[1])) return { kind: "avatar", query: bare[1], bare: true };

  // Logo and signature upload buttons.
  const upload = /^(?:upload|change|replace|choose|add|select)(?: my| the| a| custom)* (logo|signature)(?: file| image)?$/.exec(s);
  if (upload) return { kind: "upload", what: upload[1] as "logo" | "signature" };

  // "download the latest invoice pdf" / "download pdf for INV/…" on the invoice list.
  const dl = /^download(?: the)?(?: (latest|last|newest|top|first|recent|most recent|second|third))?(?: invoice)?(?: pdf)?(?: for (.+))?$/.exec(s);
  if (dl && (dl[1] || dl[2])) {
    const position = dl[1] ? (dl[1] === "last" ? -1 : /second/.test(dl[1]) ? 2 : /third/.test(dl[1]) ? 3 : 1) : null;
    return { kind: "rowDownload", position, ref: dl[2] ?? null };
  }

  // Singular "invoice" with nothing to say which one: the dashboard asks, other screens open the list.
  if (/^(open( the| an)? invoice|the invoice)$/.test(s)) return { kind: "ambiguousInvoice" };

  // Due date presets.
  if (/^(change|set)( the)? (duration|due date)$/.test(s)) return { kind: "duration" };
  const due = /^(?:(?:change|set)(?: the)? (?:duration|due date)(?: to)? |due (?:date )?(?:in )?)?(?:(?:due )?(on receipt)|(7|15|30) (?:days?|din))$/.exec(s);
  if (due) return action({ type: "set_due", days: due[1] ? 0 : Number(due[2]) });

  if (/^(save|save it|save this|save changes|save the changes|save karo|save kar do|सेव|सेव करो)$/.test(s)) return action({ type: "save" });
  if (/^(undo|undo it|redo|download|download it|download( the)? pdf)$/.test(s)) {
    return action({ type: s.startsWith("undo") ? "undo" : s === "redo" ? "redo" : "download" });
  }
  if (/^(cancel|never ?mind|leave it)$/.test(s)) return { kind: "cancel" };
  if (/^(close|close it|close this|close that|close the toggle|band karo|band kar do|बंद करो)$/.test(s)) return { kind: "close" };
  if (/^(scroll (down|up|top|bottom)|(niche|neeche) scroll( karo)?|(upar|oopar) scroll( karo)?|neeche jao|upar jao)$/.test(s)) {
    const to = /top/.test(s) ? "top" : /bottom/.test(s) ? "bottom" : /up|upar|oopar/.test(s) ? "up" : "down";
    return action({ type: "scroll", to });
  }
  if (/^((add|new)( an| one)?( extra| another| new| more)? (item|line)( item)?|another item)$/.test(s)) return { kind: "addItem" };

  const ord = new RegExp(`^(?:(?:select|pick|choose|use) )?(?:the )?(${ORDINAL_PATTERN})(?: (option|one|template|wala))?$`).exec(s);
  if (ord) {
    const noun = ord[2] === "template" ? "template" : ord[2] === "option" ? "option" : null;
    return { kind: "ordinal", n: ordinalOf(ord[1])!, noun };
  }

  if (/^(show|how many|change|select|choose|open|list)( me)?( the)?( are)?( all)? (document|doc) types?( are( there)?)?$/.test(s)) return { kind: "docTypes" };

  if (/\b(three[ -]?dots?|3[ -]?dots?|more actions|left of download)\b/.test(s) && /\b(click|open|press|tap|show)\b/.test(s) && !/invoice/.test(s)) {
    return { kind: "more" };
  }

  const invoice = /^(open|view|preview|see|edit|duplicate|copy)(?: the)? (.*?)(?: invoice)?$/.exec(s);
  if (invoice) {
    const verb = invoice[1] === "edit" ? "edit" : /duplicate|copy/.test(invoice[1]) ? "duplicate" : invoice[1] === "open" ? "open" : "view";
    const target = invoice[2].replace(/^invoice /, "");
    const position = /^(latest|newest|top|recent|most recent)$/.test(target) ? 1 : ordinalOf(target);
    const number = /\b(inv[a-z0-9/ -]*\d)\b/.exec(target)?.[1] ?? null;
    if (position !== null && /invoice/.test(s)) return { kind: "row", verb, position, ref: null };
    if (number) return { kind: "row", verb, position: null, ref: number };
  }

  const title = new RegExp(
    `^(?:(?:inside|in)(?: the)?(?: (${ORDINAL_PATTERN}))? item )?(?:add|set|write|put|change|type)(?: the)?(?: (${ORDINAL_PATTERN}))?(?: item)? (?:title|item name|item heading|line item heading)(?: (?:to|as|is))? (.+)$`,
  ).exec(s);
  if (title) {
    const row = ordinalOf(title[1] ?? title[2] ?? "");
    // Keep the speaker's own capitals where the recogniser gave them.
    const at = spoken.toLowerCase().lastIndexOf(title[3]);
    const value = at >= 0 ? spoken.slice(at, at + title[3].length) : title[3];
    return { kind: "title", value: value.replace(/^\w/, (c) => c.toUpperCase()), row };
  }

  const sw = /^(turn on|turn off|switch on|switch off|enable|disable)(?: the)? (.*?)$/.exec(s) ?? /^turn (?:the )?(.*?) (on|off)$/.exec(s);
  if (sw) {
    const verbFirst = /^(turn on|turn off|switch on|switch off|enable|disable)$/.test(sw[1]);
    const name = (verbFirst ? sw[2] : sw[1]).replace(/\b(the|switch|toggle)\b/g, " ").replace(/\s+/g, " ").trim();
    const on = verbFirst ? !/off|disable/.test(sw[1]) : sw[2] === "on";
    if (/^(dark mode|light mode|proforma|sidebar)/.test(name)) return null;
    return { kind: "switch", name: name && name !== "it" ? name : null, on };
  }

  const panel = /^(open|close|hide|collapse|expand)(?: (.*))?$/.exec(s);
  if (panel?.[2]) {
    const open = panel[1] === "open" || panel[1] === "expand";
    if (/\b(switch)\b/.test(panel[2])) return { kind: "switch", name: panel[2].replace(/\b(the|switch)\b/g, " ").replace(/\s+/g, " ").trim(), on: open };
    const id = panelNamed(panel[2].split(" "));
    if (id) return { kind: "panel", panel: id, open };
  }

  if (/template|^(select|pick|choose|use|apply) /.test(s)) {
    const t = matchTemplate(s);
    // Without the word "template" only an exact template name counts.
    if (t && (/template/.test(s) || s.endsWith(t.name.toLowerCase()))) return { kind: "template", id: t.id };
  }

  if (/^(?:open|go to|show|take me to)?\s*(?:the )?(?:new invoice|dashboard|invoices|clients|items|calendar|settings)$/.test(s) || /^(new|create) (an )?invoice$/.test(s)) {
    const actions = parseCommand(s);
    if (actions.length === 1 && actions[0].type === "navigate") return { kind: "actions", actions };
  }
  return null;
}
