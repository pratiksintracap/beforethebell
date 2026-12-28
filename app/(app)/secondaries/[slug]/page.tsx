import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getUser } from "@/lib/auth";
import { faqLd, ld, pageMeta } from "@/lib/seo";
import { esc } from "@/lib/render";
import { chipHtml, objById, objHtml } from "@/lib/obj3d";
import { SECONDARY_NOTE, listSecondaries } from "@/lib/secondaries";

// One page per secondary name, open to everyone: what is on offer in a line, the facts the desk has chosen to show, and an
// enquiry form that reaches the desk as a lead (kind "secondary"). The name comes from the database; nothing about the
// seller, and no price unless the desk has set one.
type P = { params: Promise<{ slug: string }> };
const find = async (slug: string) => (await listSecondaries()).find((x) => x.slug === slug);

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const x = await find((await params).slug);
  if (!x) return { title: "Not found", robots: { index: false, follow: false } };
  return pageMeta({ path: `/secondaries/${x.slug}`, title: `${x.name} unlisted shares`,
    description: `Existing shares in ${x.name}, an unlisted company, from a current shareholder. Send an enquiry to the desk. Detailed financials open under an NDA.` });
}

export default async function SecondaryName({ params }: P) {
  const [x, user] = await Promise.all([find((await params).slug), getUser()]);
  if (!x) notFound();
  const n = esc(x.name);
  const faq = `<div class="faq">
<details><summary>Is this an offer to sell ${n} shares?</summary><p>No. This page tells you that existing shares in ${n} may be available from a current shareholder. An enquiry starts a conversation with the desk. It is not an order, and nothing here is an offer or advice.</p></details>
<details><summary>What will I see before I decide?</summary><p>The desk shares what the seller has cleared. MIS and detailed financials are shared only after you sign an NDA.</p></details>
<details><summary>Is ${n} about to list?</summary><p>The company has not given the desk a target date for a listing, so plan to hold the shares for longer.</p></details>
<details><summary>Can the company stop the purchase?</summary><p>It may. Some companies can refuse a transfer or have the right to buy the shares first.</p></details>
<details><summary>Is ${n} involved in this sale?</summary><p>No. The name and logo belong to ${n}, which has not endorsed or arranged this sale.</p></details>
<details><summary>I hold ${n} shares. Can I sell them?</summary><p>Yes. Choose Sell in the form and tell the desk what you hold.</p></details>
</div>`;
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
          <div className="ax-know"><h2>Before you buy</h2><ul>
            <li><b>Growing, not yet profitable</b>Most companies on this shelf still make a loss.</li>
            <li><b>No listing date</b>Plan to hold the shares for longer.</li>
            <li><b>The company may need to agree</b>Some can refuse a transfer or buy the shares first.</li>
            <li><b>Financials under an NDA</b>MIS and detailed financials are shared only after you sign one.</li>
          </ul></div>
          <h2 className="sx-h">Questions</h2>
          <div className="sx-faq" dangerouslySetInnerHTML={{ __html: faq }} />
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
    </main>
  );
}
