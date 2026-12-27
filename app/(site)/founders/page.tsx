import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { content } from "@/lib/content";
import { Html } from "@/components/Chrome";
import { Readiness } from "@/components/Readiness";
import { GUIDES } from "@/lib/promoter-guides";

const D = "Put your pre-IPO round or secondary in front of registered family offices, funds and investors. The desk approves the company and, in a primary round, commits its own capital before the round opens. Tell the desk in a minute, or take the free IPO readiness check.";
export const metadata: Metadata = pageMeta({ path: "/founders", title: "List your company", description: D });

// What a promoter sees in the private portal (/founder), shown to visitors with made-up numbers.
const TILES: [string, string, string][] = [
  ["Overview views", "412", "last 30 days"],
  ["Offices that looked", "38", "since the overview went live"],
  ["NDAs signed", "14", "5 in the last 30 days"],
  ["Document opens", "57", "by 11 offices"],
  ["Questions", "9", "7 answered"],
  ["Offices asking for an allocation", "5", "₹8.5 Cr indicated of ₹25 Cr"],
];
const WEEKS = [0, 1, 1, 2, 3, 2, 2, 3];
const ROAD = ["Round closed", "Draft offer document filed", "SEBI observations", "Price band", "Listed"];

function SampleDashboard() {
  const max = Math.max(...WEEKS);
  return (
    <section className="wrap sec tight" aria-labelledby="pd-h">
      <h2 id="pd-h" className="pd-h">Your dashboard, once the round is live</h2>
      <div className="pd" role="group" aria-label="Sample promoter dashboard. The numbers are made up.">
        <div className="pd-top">
          <div><span className="pd-tag">Sample · made-up numbers</span><b>Your company</b><small>Live on the desk · room open · target listing Sept 2028</small></div>
        </div>
        <div className="pd-tiles">{TILES.map(([k, v, sub]) => <div key={k}><span>{k}</span><b>{v}</b><small>{sub}</small></div>)}</div>
        <div className="pd-two">
          <div className="pd-box"><span>NDAs signed, week by week</span>
            <div className="pd-bars" aria-hidden="true">{WEEKS.map((w, i) => <i key={i} style={{ height: `${Math.max(4, (w / max) * 100)}%` }}><em>{w || ""}</em></i>)}</div>
            <small>Last eight weeks</small></div>
          <div className="pd-box"><span>Questions from offices · 2 open</span>
            <p className="pd-q">What share of FY26 revenue came from your top five customers?</p>
            <small>You draft the answer. The desk posts it to the room.</small></div>
        </div>
        <div className="pd-box"><span>Road to listing</span>
          <ol className="pd-road">{ROAD.map((r, i) => <li key={r} className={i === 0 ? "now" : ""}><i aria-hidden="true" /><b>{r}</b>{i === 0 ? <small>Next</small> : null}</li>)}</ol></div>
        <p className="pd-note">Investors are never named to you. The desk handles every conversation with them.</p>
      </div>
    </section>
  );
}

export default function Page() {
  return (
    <main>
      <div className="wrap phead"><h1>Your raise, in front of family offices and funds.</h1><p>Once your round is live, you follow it on your own dashboard: who looked, who signed the NDA and what investors are asking.</p>
        <p className="pd-cta"><a className="btn primary" href="#desk">List your company</a></p></div>
      <SampleDashboard />
      <Readiness
        intro={<>
          <span className="eyebrow">For founders and promoters</span>
          <h2 className="tt">Tell the desk in a minute.</h2>
          <p className="lede" style={{ color: "var(--ink2)" }}>The desk takes a pre-IPO round or a secondary to its registered investors: family offices, funds and qualified individuals, patient capital. The desk first approves your company on its own diligence and, in a primary round, commits its own capital; only then does the round open to every registered investor on the desk. Name, company and a few bands are enough to start; financial statements and documents come after a mutual NDA.</p>
          <ul className="ticks">
            <li>A banker calls within two working days.</li>
            <li>The desk approves your company and, in a primary round, commits its own capital before it opens the round to all registered investors.</li>
            <li>Your round goes only to investors the desk has approved.</li>
            <li>Nothing is shared with anyone until you agree what goes in the room.</li>
          </ul>
        </>}
        form={<Html as="div" html={content("founders")} />}
      />
      <section className="wrap sec tight">
        <span className="eyebrow">Before you raise</span>
        <h2 style={{ fontSize: 24 }}>Guides for promoters</h2>
        <ul className="raise-more">{GUIDES.map((g) => <li key={g.slug}><a href={`/raise/${g.slug}`}>{g.title}</a></li>)}</ul>
      </section>
    </main>
  );
}
