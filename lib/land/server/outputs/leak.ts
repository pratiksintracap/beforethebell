import { formatINR, normaliseName } from "@/lib/land/units";

/*
 * Leak guard for buyer outputs. Before any file is released, its full text is scanned for:
 *  1. Anything from ANOTHER deal: deal names, villages (when different), survey numbers, owner names, prices.
 *  2. Anything this deal's tier must not yet reveal: in a teaser, the village, survey numbers and owner names.
 * Any hit blocks the output. The check is on the text the file is built from, so it sees exactly what the buyer sees.
 */

export type Term = { text: string; why: string };
export type Hit = Term & { at: number };

export type OtherDeal = {
  name: string;
  village: string | null;
  surveyNos: string[];
  ownerNames: string[];
  brokerName: string | null;
  rates: number[]; // per-acre figures on that deal
};

export type ThisDeal = { village: string | null; surveyNos: string[]; ownerNames: string[] };

const norm = (s: string) => normaliseName(s);

/** Survey numbers short enough to occur by chance ("12") are only matched with a "survey/gat" prefix nearby. */
function surveyTerms(nos: string[], why: string): Term[] {
  return nos.filter((s) => s.trim()).map((s) => ({ text: s.trim(), why }));
}

export function buildTerms(others: OtherDeal[], self: ThisDeal, tier: "teaser" | "im" | "data_room"): Term[] {
  const t: Term[] = [];
  const selfVillage = self.village ? norm(self.village) : null;
  const selfSurveys = new Set(self.surveyNos.map((s) => s.trim().toLowerCase()));
  const selfOwners = new Set(self.ownerNames.map(norm));
  for (const o of others) {
    t.push({ text: o.name, why: `another deal (${o.name})` });
    if (o.village && norm(o.village) !== selfVillage) t.push({ text: o.village, why: `village of ${o.name}` });
    t.push(...surveyTerms(o.surveyNos.filter((s) => !selfSurveys.has(s.trim().toLowerCase())), `survey number on ${o.name}`));
    for (const n of o.ownerNames) if (n.trim().split(/\s+/).length >= 2 && !selfOwners.has(norm(n))) t.push({ text: n, why: `owner on ${o.name}` });
    if (o.brokerName && o.brokerName.trim().split(/\s+/).length >= 2) t.push({ text: o.brokerName, why: `broker on ${o.name}` });
    for (const r of o.rates) t.push({ text: formatINR(r), why: `a price on ${o.name}` });
  }
  if (tier === "teaser") {
    if (self.village) t.push({ text: self.village, why: "village is withheld in a teaser" });
    t.push(...surveyTerms(self.surveyNos, "survey numbers are withheld in a teaser"));
    for (const n of self.ownerNames) t.push({ text: n, why: "owner names are withheld in a teaser" });
  }
  // Owner names never go in a teaser or IM; only the data room (after LOI) carries the documents that name them.
  if (tier === "im") for (const n of self.ownerNames) t.push({ text: n, why: "owner names stay out of the IM" });
  return dedupe(t);
}

function dedupe(t: Term[]): Term[] {
  const seen = new Set<string>();
  return t.filter((x) => {
    const k = x.text.toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whole-word, case-insensitive search. Short survey numbers need a survey/gat prefix within a few characters. */
export function scan(text: string, terms: Term[]): Hit[] {
  const hits: Hit[] = [];
  const hay = text.toLowerCase();
  for (const term of terms) {
    const needle = term.text.toLowerCase().trim();
    if (!needle) continue;
    const isSurvey = /survey number/.test(term.why);
    const core = escapeRe(needle);
    const re = isSurvey && needle.length <= 4 && !/[\/\-]/.test(needle)
      ? new RegExp(`(?:gat|survey|sr|s|hissa)\\.?\\s*(?:no\\.?|number)?\\s*[:#-]?\\s*${core}(?![\\p{L}\\p{N}/])`, "giu")
      : new RegExp(`(?<![\\p{L}\\p{N}])${core}(?![\\p{L}\\p{N}])`, "giu");
    const m = re.exec(hay);
    if (m) hits.push({ ...term, at: m.index });
  }
  return hits;
}
