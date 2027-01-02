import type { Metadata } from "next";
import BoardFilter from "@/components/BoardFilter";
import { onSecondary } from "@/lib/board";
import { itemListLd, ld, pageMeta } from "@/lib/seo";
import { getUser } from "@/lib/auth";
import { canSeeNames, listDeals, listUpcoming } from "@/lib/deals";
import { upcomingHtml } from "@/lib/render";
import { GROUPS, boardHtml, listSecondaries, stepsHtml, tapeHtml, crOf } from "@/lib/secondaries";

// /secondaries is a board of unlisted names; an approved visitor also sees each indicative valuation: every unlisted name on one screen, with a search box, and a row that opens the name's own page.
// A sale the desk runs as a deal is a row on the same board. Below the board, a short form for a company that is
// not on it, then how a purchase works. Nothing here gives a listing date.
const D = "Existing shares in Indian companies before they list, bought from a current shareholder. Detailed financials open under an NDA.";
export async function generateMetadata(): Promise<Metadata> {
  const names = (await listSecondaries()).map((x) => x.name);
  if (names.length < 2) return pageMeta({ path: "/secondaries", title: "Secondary rounds: existing shares before the IPO", description: D });
  return pageMeta({ path: "/secondaries", title: "Unlisted shares list: buy or sell",
    description: `Unlisted shares in Indian companies, on one list: ${names.slice(0, 6).join(", ")} and more. Enquire to buy or sell. Valuations for approved investors; detailed financials under an NDA.` });
}

export default async function Secondaries() {
  const [user, names, all, upcoming] = await Promise.all([getUser(), listSecondaries(), listDeals(), listUpcoming()]);
  const rounds = all.filter(onSecondary), coming = upcoming.filter(onSecondary);
  const canSee = await canSeeNames(user);
  const total = names.length + rounds.length;
  const see = canSee ? "yes" : user ? "wait" : "no";
  const asRows = rounds.map((d) => { const open = canSee || !!d.nameOpen; const v = crOf(d.preMoney); return { slug: d.slug, val: canSee ? v : "", gated: !!v, name: open ? d.company.replace(/\s+(Pvt\.?\s+)?(Ltd|Limited)\.?$/i, "") : d.title, sub: open ? d.title : d.category, logo: open ? d.logo : null }; });
  const groups = GROUPS.filter(([id]) => names.some((x) => x.group === id));
  return (
    <main className="axp ubp">
      <div className="wrap phead"><h1>Unlisted shares</h1>
        {/* No count of companies anywhere: the list changes from week to week (Pratik, 2 Jan 2027). */}
        <p>{total > 1 ? "Existing shares in unlisted Indian companies, bought from people who already hold them." : "Existing shares, bought from someone who holds them."} Detailed financials open under an NDA.</p></div>
      {total > 0 && <div className="wrap ub-wrap">
        <div dangerouslySetInnerHTML={{ __html: tapeHtml(names, see) }} />
        {total > 5 && <BoardFilter groups={groups} />}
        <div dangerouslySetInnerHTML={{ __html: boardHtml(names, asRows, see) }} />
      </div>}
      {total > 0 && <section className="sec tight" id="ask"><div className="wrap ub-ask">
        <div><h2>Want a company that is not on the board?</h2><p>Tell the desk which unlisted share you want to buy, or which one you hold and want to sell. The desk checks what is available and calls you within two working days.</p></div>
        <form className="form sx-form" noValidate data-lead="secondary" data-ok="Received. The desk will call you within two working days.">
          <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hp" aria-hidden="true" />
          {user?.office?.name && <input type="hidden" name="office" value={user.office.name} />}
          <label>Company<input required name="entity" maxLength={80} placeholder="Name of the company" /></label>
          <fieldset className="sx-seg"><legend>You want to</legend>
            <label><input type="radio" name="side" value="Buy" defaultChecked /><span>Buy</span></label>
            <label><input type="radio" name="side" value="Sell" /><span>Sell</span></label>
          </fieldset>
          <label>Your name<input required name="name" autoComplete="name" defaultValue={user?.name ?? ""} /></label>
          <label>Mobile<input type="tel" required name="phone" placeholder="+91" autoComplete="tel" /></label>
          <label>Email<input type="email" required name="email" autoComplete="email" defaultValue={user?.email ?? ""} /></label>
          <button className="btn primary" type="submit">Ask the desk</button>
          <p className="fine">The desk uses these details only to reply to this request. <a href="/legal">Privacy</a></p>
        </form>
      </div></section>}
      <div dangerouslySetInnerHTML={{ __html: upcomingHtml(coming, !!user) }} />
      {total > 0 && <div dangerouslySetInnerHTML={{ __html: stepsHtml() }} />}
      {!rounds.length && !names.length && <section className="sec tight"><div className="wrap"><p>Nothing is on offer right now.</p></div></section>}
      <div className="wrap"><a className="ax-link" href="/deals"><span><b>Primary rounds</b>New shares. Your money goes into the company</span><i aria-hidden="true">→</i></a></div>
      {names.length > 1 && <script type="application/ld+json" dangerouslySetInnerHTML={ld(itemListLd("Unlisted shares on Before the Bell", names.map((x) => [`${x.name} unlisted shares`, `/secondaries/${x.slug}`])))} />}
    </main>
  );
}
