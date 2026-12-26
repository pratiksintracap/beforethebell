import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { getUser } from "@/lib/auth";
import { canSeeNames } from "@/lib/deals";
import { listSecondaries, secondariesHtml } from "@/lib/secondaries";

const D = "Existing shares in well-known unlisted Indian companies, bought from a current shareholder. Detailed financials open under an NDA.";
export const metadata: Metadata = pageMeta({ path: "/secondaries", title: "Secondaries: shares in well-known unlisted companies", description: D });

export default async function Secondaries() {
  const [user, list] = await Promise.all([getUser(), listSecondaries()]);
  const canAsk = !!user && (await canSeeNames(user));
  return (
    <main>
      <div className="wrap phead"><h1>Secondaries</h1><p>Existing shares in well-known names, bought from a current shareholder. Detailed financials open under an NDA.</p></div>
      {list.length ? <div dangerouslySetInnerHTML={{ __html: secondariesHtml(list, canAsk, !!user) }} />
        : <section className="sec tight"><div className="wrap"><p>Nothing is on offer right now.</p><p><a className="btn primary" href="/deals">See the pre-IPO rounds</a></p></div></section>}
    </main>
  );
}
