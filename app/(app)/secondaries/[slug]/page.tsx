import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getUser } from "@/lib/auth";
import { crumbsLd, faqLd, ld, pageMeta } from "@/lib/seo";
import { esc } from "@/lib/render";
import { chipHtml, objById, objHtml } from "@/lib/obj3d";
import { SECONDARY_NOTE, listSecondaries, secondaryLinksHtml } from "@/lib/secondaries";

// One page per secondary name, open to everyone: what is on offer in a line, the facts the desk has chosen to show, and an
// enquiry form that reaches the desk as a lead (kind "secondary"). The name comes from the database; nothing about the
// seller, and no price unless the desk has set one. What it says about the company comes from public news only.
// The title, the description and the questions are written the way people search: "<name> unlisted share price", "how to buy".
type P = { params: Promise<{ slug: string }> };
const find = async (slug: string) => (await listSecondaries()).find((x) => x.slug === slug);

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const x = await find((await params).slug);
  if (!x) return { title: "Not found", robots: { index: false, follow: false } };
  const title = x.price ? `${x.name} unlisted share price ₹${x.price}: buy or sell` : `${x.name} unlisted shares: buy or sell`;
  const description = `${x.price ? `${x.name} unlisted share price: indicative ₹${x.price}${x.asOf ? ` (${x.asOf})` : ""}.` : `Existing shares in ${x.name}, an unlisted company.`} ${x.title}. Enquire with the desk to buy or sell. Financials under an NDA.`;
  return pageMeta({ path: `/secondaries/${x.slug}`, title, description });
}

export default async function SecondaryName({ params }: P) {
  const [x, user] = await Promise.all([find((await params).slug), getUser()]);
  if (!x) notFound();
  const n = esc(x.name);
  const f = x.facts;
  const qa: [string, string][] = [
    ...(x.price ? [[`What is the ${n} unlisted share price?`, `The indicative price on this desk is ₹${esc(x.price)} a share${x.asOf ? `, as of ${esc(x.asOf)}` : ""}. It is not a quote. The final price is agreed between the buyer and the seller.`] as [string, string]] : []),
    [`How do I buy ${n} unlisted shares in India?`, `Send an enquiry from this page. The desk calls you within two working days, confirms what is available and shares what the seller has cleared. Detailed financials come after you sign an NDA. If you go ahead, the sale is done under a share purchase agreement and the shares are transferred into your name.`],
    [`Is this an offer to sell ${n} shares?`, `No. This page tells you that existing shares in ${n} may be available from a current shareholder. An enquiry starts a conversation with the desk. It is not an order, and nothing here is an offer or advice.`],
    ["What will I see before I decide?", "The desk shares what the seller has cleared. MIS and detailed financials are shared only after you sign an NDA."],
    [`Is ${n} planning an IPO?`, f?.listing ? `${esc(f.listing)} Nothing about a listing is certain, so plan to hold the shares for longer.` : "The company has not given the desk a target date for a listing, so plan to hold the shares for longer."],
    ["Can the company stop the purchase?", "It may. Some companies can refuse a transfer or have the right to buy the shares first."],
    [`Is ${n} involved in this sale?`, `No. The name and logo belong to ${n}, which has not endorsed or arranged this sale.`],
    [`I hold ${n} shares. Can I sell them?`, "Yes. Choose Sell in the form and tell the desk what you hold."],
  ];
  const faq = `<div class="faq">${qa.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("")}</div>`;
  const more = await secondaryLinksHtml(x.id);
  const ask = faqLd(faq);
  return (
    <main className="axp" data-shelf="secondary">
      <div className="wrap sx">
        <div className="sx-main">
          <a className="sx-back" href="/secondaries">← Secondary rounds</a>
          <div className="card ax-fc sx-card">
            <div className="fc-top"><span className="fc-tags"><small className="fc-st">Existing shares</small></span>
              <span dangerouslySetInnerHTML={{ __html: x.logo ? chipHtml(x.logo, x.name, x.dark) : objHtml(objById(x.id), "fc-pic") }} /></div>
            <h1>{x.name} unlisted shares</h1>
            <p className="fc-sub">{x.title}. {x.sector}.</p>
            <div className="fc-f sx-f">
              <span><i>Round</i>Secondary</span><span><i>Listing</i>No date yet</span>
              {x.price && <span><i>Indicative price{x.asOf ? `, ${x.asOf}` : ""}</i>₹{x.price} a share</span>}
              {x.lot && <span><i>Lot</i>{x.lot}</span>}
            </div>
            {x.price && <p className="sx-ind">Indicative only. The price is agreed between the buyer and the seller.</p>}
          </div>
          {f && <section className="sx-about">
            <h2>About {x.name}</h2>
            {f.about && <p>{f.about}</p>}
            {f.rows.length > 0 && <dl>{f.rows.map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{v}</dd></div>)}</dl>}
            {f.listing && <p className="sx-list"><b>Listing plans.</b> {f.listing}</p>}
            <p className="sx-src">From public news reports{f.sources ? ` (${f.sources})` : ""}{f.asOf ? `, as of ${f.asOf}` : ""}. Not from the seller, and not verified by Before the Bell.</p>
          </section>}
          <div className="ax-know"><h2>Before you buy</h2><ul>
            <li><b>Growing, not yet profitable</b>Most companies on this shelf still make a loss.</li>
            <li><b>No listing date</b>Plan to hold the shares for longer.</li>
            <li><b>The company may need to agree</b>Some can refuse a transfer or buy the shares first.</li>
            <li><b>Financials under an NDA</b>MIS and detailed financials are shared only after you sign one.</li>
          </ul></div>
          <h2 className="sx-h">Questions</h2>
          <div className="sx-faq" dangerouslySetInnerHTML={{ __html: faq }} />
          {more && <div className="sx-morewrap" dangerouslySetInnerHTML={{ __html: more }} />}
          <p className="sx-read">Read next: <a href="/pre-ipo-investing/tax-on-pre-ipo-shares">how unlisted shares are taxed</a>, <a href="/pre-ipo-investing/lock-in-after-ipo">the lock-in after a listing</a> and <a href="/pre-ipo-investing/sell-pre-ipo-shares">how to sell unlisted shares</a>.</p>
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
      <script type="application/ld+json" dangerouslySetInnerHTML={ld(crumbsLd([["Home", "/"], ["Secondary rounds", "/secondaries"], [`${x.name} unlisted shares`, `/secondaries/${x.slug}`]]))} />
    </main>
  );
}
