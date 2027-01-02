import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getUser } from "@/lib/auth";
import { canSeeNames } from "@/lib/deals";
import { crumbsLd, faqLd, ld, pageMeta } from "@/lib/seo";
import { esc } from "@/lib/render";
import { SECONDARY_NOTE, listSecondaries, plateHtml, secondaryLinksHtml } from "@/lib/secondaries";

// One page per secondary name, open to everyone: what is on offer in a line, the facts the desk has chosen to show, and an
// enquiry form that reaches the desk as a lead (kind "secondary"). The name comes from the database; nothing about the
// seller, and no price unless the desk has set one. The page never says whose shares these are: the blocks are the
// desk's to offer ("available from our desk", Pratik, 2 Jan 2027). What it says about the company comes from public news only.
// The title, the description and the questions are written the way people search: "<name> unlisted share price", "how to buy".
type P = { params: Promise<{ slug: string }> };
const find = async (slug: string) => (await listSecondaries()).find((x) => x.slug === slug);
// One of the public facts the desk has loaded for a name, by its label: "Founders", "Investors include", "Revenue, FY26".
const row = (x: { facts?: { rows: [string, string][] } | null }, label: RegExp) => x.facts?.rows.find(([l]) => label.test(l))?.[1] ?? "";
const rowPair = (x: { facts?: { rows: [string, string][] } | null }, label: RegExp) => x.facts?.rows.find(([l]) => label.test(l));

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const x = await find((await params).slug);
  if (!x) return { title: "Not found", robots: { index: false, follow: false } };
  const title = `${x.name} unlisted shares: buy or sell`;
  const aka = row(x, /^also known as/i);
  const who = `${x.name}${aka ? ` (${aka})` : ""}`;
  const description = `${`A block of shares in ${who}, an unlisted company, available from the Before the Bell desk.`} ${x.title}. Enquire with the desk to buy or sell. Valuation for approved investors; financials under an NDA.`;
  return pageMeta({ path: `/secondaries/${x.slug}`, title, description, image: { url: `/secondaries/${x.slug}/opengraph-image`, width: 1200, height: 630, alt: `${x.name} unlisted shares` } });
}

export default async function SecondaryName({ params }: P) {
  const [x, user] = await Promise.all([find((await params).slug), getUser()]);
  if (!x) notFound();
  const n = esc(x.name);
  // The valuation is for a visitor who is signed in and approved; anyone else is asked to register.
  const see = await canSeeNames(user);
  const f = x.facts;
  // The questions are the ones people type into a search box about an unlisted share. The answers about the company come
  // only from the public facts the desk has loaded for it. Nothing here says when, or whether, the company will list.
  const short = n.replace(/^The /, "");
  const founded = row(x, /^founded$/i), founders = row(x, /^founders?$/i), investors = row(x, /^investors/i), based = row(x, /^(headquarters|based in)$/i);
  const revenue = rowPair(x, /^revenue/i), round = rowPair(x, /^last reported/i), aka = row(x, /^also known as/i);
  const period = revenue ? revenue[0].replace(/^revenue,?\s*/i, "") : "";
  const opt = (q: string, a: string | false | null | undefined) => (a ? [[q, a] as [string, string]] : []);
  const qa: [string, string][] = [
    ...opt(`What is the ${short} unlisted share price?`, see && x.val ? `The desk shows ${n} at an indicative valuation of ₹${esc(x.val)} Cr${x.asOf ? `, as of ${esc(x.asOf)}` : ""}. The price per share follows from that valuation and the desk gives it when you enquire. It is not a quote. The final price is agreed with the desk.` : `The desk shows its indicative valuation for ${n} to investors whose office is registered and approved, and gives the price per share when you enquire. <a href="/register">Register your office</a> to see it. The final price is agreed between the buyer and the seller.`),
    [`Is ${n} listed on NSE or BSE?`, `No. ${n} is an unlisted company, so its shares do not trade on NSE or BSE. Its shares change hands privately, off the exchange.`],
    [`How do I buy ${n} unlisted shares in India?`, `Send an enquiry from this page. The desk calls you within two working days, confirms what is available and shares a summary of the company. Detailed financials come after you sign an NDA. If you go ahead, the sale is done under a share purchase agreement and the shares are transferred into your name. Our guide on <a href="/pre-ipo-investing/buy-unlisted-shares">how to buy unlisted shares</a> explains each step.`],
    ...opt(`Is ${n} the same as ${esc(aka)}?`, aka && `Yes. ${n} and ${esc(aka)} are names for the same company.`),
    ...opt(`Who founded ${n}?`, founders && `${n} was founded ${founded ? `in ${esc(founded)} ` : ""}by ${esc(founders)}.`),
    ...opt(`Who are the investors in ${n}?`, investors && `Investors reported in the news include ${esc(investors)}.`),
    ...opt(`What is ${n}'s revenue?`, revenue && `${period ? `For ${esc(period)}: ` : ""}${esc(revenue[1])}. This is from public news reports and is not verified by the desk.`),
    ...opt(`What was ${n}'s last funding round?`, round && `${esc(round[1])}.`),
    ...opt(`Where is ${n} based?`, based && `${n} is based in ${esc(based)}.`),
    [`How are gains on ${n} unlisted shares taxed?`, `They follow the rules for unlisted shares, which differ from listed shares. See <a href="/pre-ipo-investing/tax-on-pre-ipo-shares">how unlisted shares are taxed</a> and confirm with your CA.`],
    [`Is this an offer to sell ${n} shares?`, `No. This page tells you that the desk may have a block of ${n} shares available. An enquiry starts a conversation with the desk. It is not an order, and nothing here is an offer or advice.`],
    ["What will I see before I decide?", "The desk shares a summary of the company first. MIS and detailed financials are shared only after you sign an NDA."],
    ["Can the company stop the purchase?", "It may. Some companies can refuse a transfer or have the right to buy the shares first."],
    [`Is ${n} involved in this sale?`, `No. The name and logo belong to ${n}, which has not endorsed or arranged this sale.`],
    [`I hold ${n} shares. Can I sell them?`, "Yes. Choose Sell in the form and tell the desk what you hold."],
  ];
  const faq = `<div class="faq">${qa.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("")}</div>`;
  const more = await secondaryLinksHtml(x.id, see);
  const ask = faqLd(faq);
  return (
    <main className="axp" data-shelf="secondary">
      <div className="wrap sx">
        <div className="sx-main">
          <a className="sx-back" href="/secondaries">← Unlisted shares</a>
          <div className="uh">
            <div className="uh-top"><span dangerouslySetInnerHTML={{ __html: plateHtml(x) }} /><h1>{x.name} unlisted shares</h1></div>
            <p className="uh-sub">{x.title}</p>
            <div className="uh-price">{!see ? <b className="rq">Valuation for approved investors</b> : x.val ? <><b>₹{x.val} Cr</b><span>valuation, indicative{x.asOf ? ` as of ${x.asOf}` : ""}</span></> : <b className="rq">Valuation on request</b>}</div>
            {x.lot && <p className="uh-sub">Lot: {x.lot}</p>}
            {!see ? (user ? <p className="uh-ind">Your office is with the desk for approval. The valuation opens once it is approved.</p> : <p className="uh-gate"><a className="btn gold" href="/register">Register</a><a className="btn ghost" href="/login">Sign in</a></p>)
              : <p className="uh-ind">{x.val ? "Not a quote. Send an enquiry for the price per share; the final price is agreed with the desk." : "Send an enquiry and the desk will tell you the valuation and the price."}</p>}
          </div>
          {f && <section className="sx-about">
            <h2>About {x.name}</h2>
            {f.about && <p>{f.about}</p>}
            {f.rows.length > 0 && <dl className="uf">{f.rows.map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{v}</dd></div>)}</dl>}
            <p className="sx-src">From public news reports{f.sources ? ` (${f.sources})` : ""}{f.asOf ? `, as of ${f.asOf}` : ""}. Not verified by Before the Bell.</p>
          </section>}
          <div className="ax-know"><h2>Before you buy</h2><ul>
            <li><b>Growing, not yet profitable</b>Most companies on this shelf still make a loss.</li>
            <li><b>You may hold for years</b>Plan for a long wait before you can sell.</li>
            <li><b>The company may need to agree</b>Some can refuse a transfer or buy the shares first.</li>
            <li><b>Financials under an NDA</b>MIS and detailed financials are shared only after you sign one.</li>
          </ul></div>
          <h2 className="sx-h">Questions about {x.name} unlisted shares</h2>
          <div className="sx-faq" dangerouslySetInnerHTML={{ __html: faq }} />
          {more && <div className="sx-morewrap" dangerouslySetInnerHTML={{ __html: more }} />}
          <p className="sx-read">Read next: <a href="/pre-ipo-investing/buy-unlisted-shares">how to buy unlisted shares</a>, <a href="/pre-ipo-investing/tax-on-pre-ipo-shares">how unlisted shares are taxed</a>, <a href="/pre-ipo-investing/lock-in-after-ipo">the lock-in after a listing</a> and <a href="/pre-ipo-investing/sell-pre-ipo-shares">how to sell unlisted shares</a>.</p>
          <p className="fine">{SECONDARY_NOTE} Unlisted shares are hard to sell and can lose their entire value.</p>
        </div>
        <aside className="sx-side" id="enquire">
          <form className="form sx-form" noValidate data-lead="secondary" data-ok="Received. The desk will call you within two working days.">
            <h2>Send an enquiry</h2>
            <p className="fine">This raises a request with the desk. It is not an order.</p>
            <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hp" aria-hidden="true" />
            <input type="hidden" name="entity" value={x.name} />
            {user?.office?.name && <input type="hidden" name="office" value={user.office.name} />}
            <fieldset className="sx-seg"><legend>You want to</legend>
              <label><input type="radio" name="side" value="Buy" defaultChecked /><span>Buy</span></label>
              <label><input type="radio" name="side" value="Sell" /><span>Sell</span></label>
            </fieldset>
            <label>Number of shares, or amount<input name="quantity" inputMode="text" placeholder="e.g. 5,000 shares or ₹50 lakh" maxLength={60} /></label>
            <label>Your name<input required name="name" autoComplete="name" defaultValue={user?.name ?? ""} /></label>
            <label>Mobile<input type="tel" required name="phone" placeholder="+91" autoComplete="tel" /></label>
            <label>Email<input type="email" required name="email" autoComplete="email" defaultValue={user?.email ?? ""} /></label>
            <label>Message (optional)<textarea name="message" rows={3} maxLength={800} placeholder="Anything the desk should know" /></label>
            <button className="btn primary" type="submit">Show interest</button>
            <p className="fine">The desk uses these details only to reply to this enquiry. <a href="/legal">Privacy</a></p>
          </form>
        </aside>
      </div>
      {ask && <script type="application/ld+json" dangerouslySetInnerHTML={ld(ask)} />}
      <script type="application/ld+json" dangerouslySetInnerHTML={ld(crumbsLd([["Home", "/"], ["Unlisted shares", "/secondaries"], [`${x.name} unlisted shares`, `/secondaries/${x.slug}`]]))} />
    </main>
  );
}
