import { requireAdmin } from "@/lib/auth";
import { emailerCampaigns, emailerStats } from "@/lib/emailer";
import { refreshEmailer } from "./actions";

// What each emailer from the desk produced: delivery, opens and clicks from the mail service, the visits its links
// brought to the site, which offices came and what they opened, and the registrations and enquiries that followed.
export const dynamic = "force-dynamic";
const fmt = (d: Date | null) => (d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—");
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
const STATUS: Record<string, string> = { sent: "Sent", delivered: "Delivered", opened: "Opened", clicked: "Clicked", bounced: "Bounced", complained: "Marked as spam", delivery_delayed: "Delayed", suppressed: "Not sent, address blocked earlier" };
const ORDER: Record<string, number> = { clicked: 0, opened: 1, delivered: 2, sent: 3, delivery_delayed: 3, bounced: 4, complained: 4, suppressed: 4 };

export default async function Emailer({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  await requireAdmin();
  const list = (await emailerCampaigns()).filter((c) => !/-test$/.test(c.campaign));
  const pick = (await searchParams).c;
  const campaign = list.find((c) => c.campaign === pick)?.campaign ?? list[0]?.campaign;
  if (!campaign) return (<><h1 style={{ fontSize: 30, margin: "6px 0 10px" }}>Emailer results</h1><p className="fine">No emailer has been sent yet.</p></>);
  const s = await emailerStats(campaign);
  const people = [...s.people].sort((a, b) => b.visits - a.visits || (ORDER[a.status] ?? 3) - (ORDER[b.status] ?? 3) || a.to.localeCompare(b.to));
  // No report back from the mail service (its key may only be allowed to send): show a dash, not a misleading zero.
  const blind = s.sent > 0 && s.delivered === 0 && s.bounced === 0;
  const base = blind ? s.sent : s.delivered, of = blind ? "of sent" : "of delivered";
  const nums: [string, string, string][] = [
    ["Sent", String(s.sent), fmt(s.firstSent)],
    ["Delivered", blind ? "—" : String(s.delivered), blind ? "no report from the mail service yet" : `${pct(s.delivered, s.sent)} of sent`],
    ["Opened", blind ? "—" : String(s.opened), blind ? "" : `${pct(s.opened, s.delivered)} of delivered`],
    ["Clicked a link", blind ? "—" : String(s.clicked), blind ? "" : `${pct(s.clicked, s.delivered)} of delivered`],
    ["Bounced", blind ? "—" : String(s.bounced), blind ? "" : s.bounced ? "bounced, or blocked from an earlier bounce" : "none"],
    ["Offices that visited", String(s.visitors), `${pct(s.visitors, base)} ${of}`],
    ["Pages opened on the site", String(s.pageViews), s.forwarded ? `${s.forwarded} from forwarded or untagged links` : "by those offices"],
    ["Registered", String(s.registrations.length), "after coming from this emailer"],
    ["Enquiries", String(s.enquiries.length), "after coming from this emailer"],
  ];
  return (
    <>
      <h1 style={{ fontSize: 30, margin: "6px 0 6px" }}>Emailer results</h1>
      <p className="fine" style={{ marginBottom: 14, maxWidth: 780 }}>{s.subject ? <>“{s.subject}” · </> : null}campaign {campaign}. Delivery, opens and clicks come from the mail service and update when you press the button, and once a day on their own. Opens are only counted when the reader&apos;s mail app loads images, and a click can be a company&apos;s mail scanner checking the link. A visit is counted only after someone scrolls or taps on the site, so visits are the surer number.</p>
      {list.length > 1 && <p className="fine" style={{ marginBottom: 12 }}>Other emailers: {list.filter((c) => c.campaign !== campaign).map((c) => <a key={c.campaign} href={`/admin/emailer?c=${c.campaign}`} style={{ marginRight: 12 }}>{c.campaign} ({c.sent})</a>)}</p>}
      <form action={refreshEmailer} style={{ margin: "0 0 14px" }}><input type="hidden" name="campaign" value={campaign} /><button className="btn sm" type="submit">Update delivery, opens and clicks</button></form>

      {blind && <p className="notice" style={{ marginBottom: 14, maxWidth: 780 }}>No delivery report has come back from the mail service. If pressing Update does not change that, the site&apos;s mail key is only allowed to send, not to read reports: delivery, opens and clicks can then be seen in the mail service&apos;s own dashboard. Visits, pages, registrations and enquiries below are the site&apos;s own count and are not affected.</p>}
      <div className="cmpwrap"><table className="cmp plain"><thead><tr><th>What</th><th>Count</th><th></th></tr></thead><tbody>
        {nums.map(([k, v, note]) => <tr key={k}><td>{k}</td><td><b>{v}</b></td><td className="fine">{note}</td></tr>)}
      </tbody></table></div>

      <h2 style={{ fontSize: 22, margin: "26px 0 10px" }}>Pages opened</h2>
      {s.topPages.length ? <div className="cmpwrap"><table className="cmp plain"><thead><tr><th>Page</th><th>Times</th></tr></thead><tbody>
        {s.topPages.map((p) => <tr key={p.p}><td><a href={p.p}>{p.p}</a></td><td>{p.n}</td></tr>)}
      </tbody></table></div> : <p className="fine">No visits yet.</p>}

      {(s.registrations.length > 0 || s.enquiries.length > 0) && <>
        <h2 style={{ fontSize: 22, margin: "26px 0 10px" }}>Registrations and enquiries</h2>
        <ul className="feed">
          {s.registrations.map((r, i) => <li key={`r${i}`}><span className="mono">{fmt(r.at)}</span>{r.office || "An office"} registered</li>)}
          {s.enquiries.map((e, i) => <li key={`e${i}`}><span className="mono">{fmt(e.at)}</span>{e.name} asked about {e.company || "a company"}{e.side ? ` (${e.side})` : ""}</li>)}
        </ul>
      </>}

      <h2 style={{ fontSize: 22, margin: "26px 0 10px" }}>By office</h2>
      <p className="fine" style={{ marginBottom: 10 }}>Offices that visited are first, then those that clicked or opened.</p>
      <div className="cmpwrap"><table className="cmp plain"><thead><tr><th>Office</th><th>The email</th><th>Visits to the site</th><th>Pages they opened</th><th>Last visit</th></tr></thead><tbody>
        {people.map((p) => <tr key={p.to}><td>{p.firm || "—"}<br /><small className="fine">{p.to}</small></td><td>{blind ? "Sent" : STATUS[p.status] ?? p.status}</td><td>{p.visits || "—"}</td>
          <td><small>{p.pages.length ? p.pages.join(" · ") : "—"}</small></td><td>{p.visits ? fmt(p.lastVisit) : "—"}</td></tr>)}
      </tbody></table></div>
    </>
  );
}
