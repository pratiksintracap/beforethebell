import DATA from "@/lib/ipo-calendar.json";

// The public IPO calendar: main-board and SME issues, dates and terms as filed. Facts only, no view on any issue.
// lib/ipo-calendar.json is refreshed every week by a scheduled task; each issue moves between sections by date.

export type Ipo = { name: string; board: "Mainboard" | "SME"; exchange?: string; open: string; close: string; allotment?: string; listing?: string; band?: string; sizeCr?: number; lot?: number };
export type Phase = "open" | "soon" | "closed" | "listed";

export const IPO_DATA = DATA as { asOf: string; entries: Ipo[]; sources: { title: string; url: string }[] };

/** Today in India as YYYY-MM-DD. */
export const istToday = (now = new Date()) => new Date(+now + 5.5 * 36e5).toISOString().slice(0, 10);

/** Where an issue stands on a given day: opening soon, open now, closed and waiting to list, or listed. */
export function phase(i: Ipo, today: string): Phase {
  if (today < i.open) return "soon";
  if (today <= i.close) return "open";
  if (i.listing && today >= i.listing) return "listed";
  return "closed";
}

const daysBefore = (today: string, n: number) => new Date(Date.parse(today) - n * 864e5).toISOString().slice(0, 10);

/** The list is refreshed by hand or by a scheduled task. If nobody has refreshed it for more than ten days, the page
 *  must say so and stop calling anything "open now" or "opening soon": an old list read as today's is wrong. */
export const STALE_DAYS = 10;
export const isStale = (today = istToday()) => IPO_DATA.asOf < daysBefore(today, STALE_DAYS);

export function calendar(today = istToday()) {
  const out: Record<Phase, Ipo[]> = { open: [], soon: [], closed: [], listed: [] };
  const monthAgo = daysBefore(today, 30), longClosed = daysBefore(today, 14);
  for (const i of IPO_DATA.entries) {
    const p = phase(i, today);
    if (p === "listed" && (i.listing ?? "") < monthAgo) continue;
    // An issue that closed over two weeks ago has listed by now, whether or not its listing day was ever filled in.
    if (p === "closed" && i.close < longClosed) continue;
    out[p].push(i);
  }
  out.open.sort((a, b) => a.close.localeCompare(b.close));
  out.soon.sort((a, b) => a.open.localeCompare(b.open));
  out.closed.sort((a, b) => (a.listing ?? "9").localeCompare(b.listing ?? "9"));
  out.listed.sort((a, b) => (b.listing ?? "").localeCompare(a.listing ?? ""));
  return out;
}

/** The working week the page leads with, Monday to Friday: the current week, or the coming one on a weekend.
 *  Each day carries the issues that open, close and list on it, so a quiet day is shown as quiet, not left out. */
export function weekPlan(today = istToday()) {
  const d = Date.parse(`${today}T00:00:00Z`), dow = new Date(d).getUTCDay();
  const mon = d + (dow === 6 ? 2 : dow === 0 ? 1 : 1 - dow) * 864e5;
  return Array.from({ length: 5 }, (_, k) => {
    const day = new Date(mon + k * 864e5).toISOString().slice(0, 10);
    return { day, opens: IPO_DATA.entries.filter((i) => i.open === day), closes: IPO_DATA.entries.filter((i) => i.close === day), lists: IPO_DATA.entries.filter((i) => i.listing === day) };
  });
}
export const fmtWeekday = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

export const fmtDay = (d?: string) => (d ? new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }) : "To be announced");
