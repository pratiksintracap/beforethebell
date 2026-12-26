import { onPrimary } from "@/lib/board";

// Whose name everyone may see. Only a pure secondary: new shares in an unlisted company may not be offered to the public
// (see How it works and Legal), so a round that puts money into the company never shows its name to a visitor.
export const nameMayOpen = (d: { issue?: string | null; category: string }) => !onPrimary(d);
export function parseIds(v: string | null | undefined): number[] {
  try { const a = JSON.parse(v || "[]"); return Array.isArray(a) ? a.filter((x) => Number.isInteger(x)) : []; } catch { return []; }
}
/** The heading for a visitor: the company's name when it is open to all, else the anonymised title. */
export const publicTitle = (d: { nameOpen?: boolean; company: string; title: string }) => (d.nameOpen ? d.company : d.title);
