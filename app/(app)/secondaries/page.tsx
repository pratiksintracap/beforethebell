import type { Metadata } from "next";
import { onSecondary } from "@/lib/board";
import { pageMeta } from "@/lib/seo";
import { getUser } from "@/lib/auth";
import { canSeeNames, listDeals, listUpcoming, signedDealIds } from "@/lib/deals";
import { shelfHtml, upcomingHtml } from "@/lib/render";
import { listSecondaries, secondariesHtml } from "@/lib/secondaries";

const D = "Existing shares in Indian companies before they list, bought from a current shareholder. Detailed financials open under an NDA.";
export const metadata: Metadata = pageMeta({ path: "/secondaries", title: "Secondary rounds: existing shares before the IPO", description: D });

export default async function Secondaries() {
  const [user, names, all, upcoming] = await Promise.all([getUser(), listSecondaries(), listDeals(), listUpcoming()]);
  const rounds = all.filter(onSecondary), coming = upcoming.filter(onSecondary);
  const [signed, canSee] = await Promise.all([signedDealIds(user?.officeId), canSeeNames(user)]);
  return (
    <main className="axp">
      <div className="wrap phead"><h1>Secondary rounds</h1><p>Existing shares, bought from someone who holds them. Detailed financials open under an NDA.</p></div>
      {rounds.length > 0 && <section className="sec tight"><div className="wrap">
        <div className="sec-head"><h2>Heading for an IPO</h2></div>
        <div className="shelf" dangerouslySetInnerHTML={{ __html: shelfHtml(rounds, signed, canSee) }} />
      </div></section>}
      <div dangerouslySetInnerHTML={{ __html: secondariesHtml(names, !!user && canSee, !!user) }} />
      <div dangerouslySetInnerHTML={{ __html: upcomingHtml(coming, !!user) }} />
      {!rounds.length && !names.length && <section className="sec tight"><div className="wrap"><p>Nothing is on offer right now.</p></div></section>}
      <div className="wrap"><a className="ax-link" href="/deals"><span><b>Primary rounds</b>New shares. Your money goes into the company</span><i aria-hidden="true">→</i></a></div>
    </main>
  );
}
