import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BOARDS, boardLabel, isBoard, onPrimary } from "@/lib/board";
import { pageMeta } from "@/lib/seo";
import { getUser } from "@/lib/auth";
import { listDeals, signedDealIds, canSeeNames, listUpcoming } from "@/lib/deals";
import { shelfHtml, upcomingHtml } from "@/lib/render";

const D = "Pre-IPO rounds in profitable, IPO-bound Indian companies, a new one about every fortnight. Approved investors see each company by name.";
export const metadata: Metadata = pageMeta({ path: "/deals", title: "Primary pre-IPO rounds", description: D });

export default async function DealsPage({ searchParams }: { searchParams: Promise<{ board?: string; round?: string }> }) {
  const { board, round } = await searchParams;
  if (round === "secondary") redirect("/secondaries");
  const [user, all, upcoming] = await Promise.all([getUser(), listDeals(), listUpcoming()]);
  const pick = isBoard(board) ? board : null;
  const rounds = all.filter(onPrimary), coming = upcoming.filter(onPrimary);
  const deals = rounds.filter((d) => !pick || d.board === pick);
  const href = (b: string | null) => (b ? `/deals?board=${b}` : "/deals");
  const [signed, names] = await Promise.all([signedDealIds(user?.officeId), canSeeNames(user)]);
  return (
    <main className="axp">
      <div className="wrap phead">
        <h1>Primary rounds</h1>
        <p>{user ? "New shares. Your money goes into the company." : "New shares. Your money goes into the company. Names, numbers and pitch decks open once your office is approved."}</p>
      </div>
      <section className="sec tight"><div className="wrap">
        {BOARDS.every((b) => rounds.some((d) => d.board === b.id)) && <nav className="boardf" aria-label="Filter rounds">
          <a href={href(null)} className={!pick ? "on" : ""}>Any listing</a>
          {BOARDS.map((b) => <a key={b.id} href={href(b.id)} className={pick === b.id ? "on" : ""}>{b.label} ({rounds.filter((d) => d.board === b.id).length})</a>)}
        </nav>}
        {pick && !deals.length && <p className="fine">No {boardLabel(pick)} rounds right now.</p>}
        <div className="shelf" dangerouslySetInnerHTML={{ __html: shelfHtml(deals, signed, names) }} />
      </div></section>
      <div dangerouslySetInnerHTML={{ __html: upcomingHtml(coming, !!user) }} />
      <div className="wrap" id="secondaries"><a className="ax-link" href="/secondaries"><span><b>Unlisted shares</b>Blocks in unlisted companies, available from our desk</span><i aria-hidden="true">→</i></a></div>
    </main>
  );
}
