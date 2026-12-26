import type { Metadata } from "next";
import { BOARDS, ISSUES, boardLabel, isBoard, issueMatch } from "@/lib/board";
import { pageMeta } from "@/lib/seo";
import { getUser } from "@/lib/auth";
import { listDeals, signedDealIds, canSeeNames, listUpcoming } from "@/lib/deals";
import { shelfHtml, upcomingHtml } from "@/lib/render";
import { listSecondaries, secondariesHtml } from "@/lib/secondaries";

const D = "Pre-IPO rounds in profitable, IPO-bound Indian companies, a new one about every fortnight. Approved investors see each company by name.";
export const metadata: Metadata = pageMeta({ path: "/deals", title: "Pre-IPO deals on the desk", description: D });

export default async function DealsPage({ searchParams }: { searchParams: Promise<{ board?: string; round?: string }> }) {
  const { board, round } = await searchParams;
  const [user, all, upcoming] = await Promise.all([getUser(), listDeals(), listUpcoming()]);
  const pick = isBoard(board) ? board : null;
  const rnd = round === "primary" || round === "secondary" ? round : null;
  const deals = all.filter((d) => (!pick || d.board === pick) && (!rnd || issueMatch(d.issue, rnd)));
  const href = (b: string | null, r: string | null) => { const p = new URLSearchParams(); if (b) p.set("board", b); if (r) p.set("round", r); const s = p.toString(); return `/deals${s ? `?${s}` : ""}`; };
  const [signed, names] = await Promise.all([signedDealIds(user?.officeId), canSeeNames(user)]);
  const secondaries = await listSecondaries();
  return (
    <main>
      <div className="wrap phead">
        <h1>Deals</h1>
        <p>{user ? "Every round on the desk." : "Company names, numbers and pitch decks open once your office is approved."}</p>
      </div>
      <section className="sec tight"><div className="wrap">
        {all.some((d) => d.board || d.issue) && <nav className="boardf" aria-label="Filter deals">
          <a href={href(null, rnd)} className={!pick ? "on" : ""}>Any listing</a>
          {BOARDS.map((b) => <a key={b.id} href={href(b.id, rnd)} className={pick === b.id ? "on" : ""}>{b.label} ({all.filter((d) => d.board === b.id && (!rnd || issueMatch(d.issue, rnd))).length})</a>)}
          <span className="sep" aria-hidden="true" />
          <a href={href(pick, null)} className={!rnd ? "on" : ""}>Any round</a>
          {ISSUES.filter((x) => x.id !== "mixed").map((b) => <a key={b.id} href={href(pick, b.id)} className={rnd === b.id ? "on" : ""}>{b.label} ({all.filter((d) => issueMatch(d.issue, b.id) && (!pick || d.board === pick)).length})</a>)}
        </nav>}
        {(pick || rnd) && !deals.length && <p className="fine">No {[pick ? boardLabel(pick) : "", rnd ?? ""].filter(Boolean).join(" ")} deals on the shelf right now.</p>}
        <div className="shelf" dangerouslySetInnerHTML={{ __html: shelfHtml(deals, signed, names) }} />
      </div></section>
      <div dangerouslySetInnerHTML={{ __html: secondariesHtml(secondaries, names && !!user, !!user) }} />
      <div dangerouslySetInnerHTML={{ __html: upcomingHtml(upcoming, !!user) }} />
    </main>
  );
}
