// A visitor searched the unlisted shares list for a company that is not on it. The desk keeps a log of those
// names: it shows which shares people come looking for. Only the name typed is kept, never who typed it unless
// they are signed in.

/** The name as the desk's log keeps it: letters, digits, spaces and & . ' - only, 3 to 60 characters, with at least one letter. "" if it is not a name. */
export function cleanTerm(v: unknown): string {
  const s = String(v ?? "").normalize("NFKC").replace(/[^\p{L}\p{N} &.'-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60).trim();
  return s.length >= 3 && /\p{L}/u.test(s) ? s : "";
}

export type Miss = { q: string; at: Date; officeId?: number | null };
export type MissRow = { q: string; times: number; offices: number; last: Date };

/** One row per name, most searched first. A name that is only the start of a longer one ("zep" before "zepto") is
 *  someone pausing mid-word, so it is counted under the longer name. */
export function rollUp(list: Miss[]): MissRow[] {
  const by = new Map<string, { q: string; times: number; offices: Set<number>; last: Date }>();
  for (const m of list) {
    const q = cleanTerm(m.q); if (!q) continue;
    const k = q.toLowerCase(), r = by.get(k) ?? { q, times: 0, offices: new Set<number>(), last: m.at };
    r.times++; if (m.officeId) r.offices.add(m.officeId); if (m.at > r.last) r.last = m.at;
    by.set(k, r);
  }
  const keys = [...by.keys()].sort((a, b) => b.length - a.length);
  for (const k of [...keys].reverse()) {
    const longer = keys.find((x) => x.length > k.length && x.startsWith(k));
    if (!longer) continue;
    const a = by.get(k)!, b = by.get(longer)!;
    b.times += a.times; a.offices.forEach((o) => b.offices.add(o)); if (a.last > b.last) b.last = a.last;
    by.delete(k);
  }
  return [...by.values()].map((r) => ({ q: r.q, times: r.times, offices: r.offices.size, last: r.last }))
    .sort((a, b) => b.times - a.times || +b.last - +a.last);
}
