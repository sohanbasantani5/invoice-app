/**
 * Named fields and dropdowns of the invoice editor that voice can go straight to, with the section each one
 * lives in (collapsed sections are opened first). Pure.
 */
import { plain } from "./ordinals";

export type FieldKey = "client_type" | "document_type" | "place_of_supply" | "state" | "unit" | "gst" | "contact_person" | "address" | "city" | "pincode" | "email" | "phone";
export type SectionId = "bill-to" | "tax";

export type FieldDef = {
  key: FieldKey;
  label: string;
  kind: "select" | "input";
  names: string[];
  /** The element's selector; `row` is the 0-based item row for per-item fields. */
  selector: (row: number) => string;
  section: SectionId | null;
};

export const FIELDS: FieldDef[] = [
  { key: "client_type", label: "Client type", kind: "select", names: ["client type", "customer type"], selector: () => "#buyer-type", section: "bill-to" },
  { key: "document_type", label: "Document type", kind: "select", names: ["document type", "doc type", "invoice type"], selector: () => "#doc_type", section: null },
  { key: "place_of_supply", label: "Place of supply", kind: "select", names: ["place of supply"], selector: () => "#place_of_supply_code", section: "tax" },
  { key: "state", label: "State", kind: "select", names: ["state"], selector: () => "#buyer-state_code", section: "bill-to" },
  { key: "unit", label: "Unit", kind: "select", names: ["unit"], selector: (row) => `#line-${row}-unit`, section: null },
  { key: "gst", label: "GST rate", kind: "select", names: ["gst rate", "gst"], selector: (row) => `#line-${row}-gst`, section: null },
  { key: "contact_person", label: "Contact person", kind: "input", names: ["contact person", "contact"], selector: () => "#buyer-contact", section: "bill-to" },
  { key: "address", label: "Address", kind: "input", names: ["address"], selector: () => "#buyer-address", section: "bill-to" },
  { key: "city", label: "City", kind: "input", names: ["city"], selector: () => "#buyer-city", section: "bill-to" },
  { key: "pincode", label: "PIN code", kind: "input", names: ["pin code", "pincode", "pin"], selector: () => "#buyer-pincode", section: "bill-to" },
  { key: "email", label: "Email", kind: "input", names: ["client email", "email"], selector: () => "#buyer-email", section: "bill-to" },
  { key: "phone", label: "Phone", kind: "input", names: ["phone", "mobile"], selector: () => "#buyer-phone", section: "bill-to" },
];

export const fieldByName = (name: string): FieldDef | undefined => FIELDS.find((f) => f.names.includes(name));

/** Words that name a field rather than say what to put in it. */
const LABEL_WORDS = new Set(["name", "client name", "customer name", "company name", "type", "details", "detail", "info", "information", ...FIELDS.flatMap((f) => f.names)]);

/** True for "type", "client type", "state"…: a label, never a real client name. */
export function isLabelOnlyValue(value: string): boolean {
  return LABEL_WORDS.has(plain(value));
}

/** Names of every field mentioned in a phrase, longest first, for opening the section they live in. */
export const FIELD_NAMES_PATTERN = FIELDS.flatMap((f) => f.names)
  .sort((a, b) => b.length - a.length)
  .join("|");
