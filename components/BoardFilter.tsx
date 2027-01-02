"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";

// The search box and the filter above the board on /secondaries. The rows are written by the server (lib/secondaries
// boardHtml), so the page reads the same without script; this only hides the rows that do not match.
// A search that matches no company turns into a request on the spot: the name typed is already filled in, the visitor
// picks Buy or Sell and sends it. Someone signed in sends it in one tap. The name also goes to the desk's log of
// searches with no match (lib/search-miss).
export default function BoardFilter({ groups, me = null }: { groups: [string, string][]; me?: { name: string } | null }) {
  const [q, setQ] = useState("");
  const [g, setG] = useState("");
  const [hit, setHit] = useState<"some" | "other" | "none">("some");
  const [side, setSide] = useState<"Buy" | "Sell">("Buy");
  const [busy, setBusy] = useState(false);
  const [sentFor, setSentFor] = useState("");
  const [err, setErr] = useState("");
  const logged = useRef(new Set<string>());
  const term = q.trim().replace(/\s+/g, " ").slice(0, 60);

  useEffect(() => {
    const s = term.toLowerCase();
    let shown = 0, any = 0;
    document.querySelectorAll<HTMLElement>("#ub-rows > li").forEach((r) => {
      const m = !s || (r.dataset.n ?? "").includes(s), ok = m && (!g || r.dataset.g === g);
      if (m) any++;
      r.hidden = !ok;
      if (ok) shown++;
    });
    const board = document.getElementById("board");
    if (board) board.hidden = shown === 0;
    setHit(shown ? "some" : any ? "other" : "none");
  }, [term, g]);

  // The desk's log: sent once per name, two seconds after the visitor stops typing.
  useEffect(() => {
    const k = term.toLowerCase();
    if (hit !== "none" || term.length < 3 || logged.current.has(k)) return;
    const t = setTimeout(() => {
      logged.current.add(k);
      fetch("/api/track", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ k: "search_miss", q: term }), keepalive: true }).catch(() => {});
    }, 2000);
    return () => clearTimeout(t);
  }, [hit, term]);

  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = e.currentTarget;
    if (!f.reportValidity() || busy) return;
    const fd = new FormData(f);
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/leads", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "secondary", entity: term, side, via: "Search, not on the list", website: fd.get("website") ?? "", ...(me ? {} : { name: fd.get("name"), phone: fd.get("phone") }) }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "That did not go through. Please try again.");
      setSentFor(term);
    } catch (x) { setErr(x instanceof Error ? x.message : "That did not go through. Please try again."); }
    setBusy(false);
  }

  const sent = !!sentFor && sentFor === term;
  return (
    <div className="ub-find">
      <label className="ub-search">
        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="m13.2 13.2 3.6 3.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a company" aria-label="Search a company" autoComplete="off" />
      </label>
      <div className="ub-chips" role="group" aria-label="Show one kind of company">
        <button type="button" aria-pressed={!g} onClick={() => setG("")}>All</button>
        {groups.map(([id, label]) => <button key={id} type="button" aria-pressed={g === id} onClick={() => setG(g === id ? "" : id)}>{label}</button>)}
      </div>
      {hit === "other" && <p className="ub-other" role="status">“{term}” is on the list under another group. <button type="button" onClick={() => setG("")}>Show all</button></p>}
      {hit === "none" && term.length >= 2 && <div className="ub-miss" role="status">
        {sent ? <>
          <h2>Request received for {term}</h2>
          <p>The desk checks what is available and calls you within two working days.</p>
        </> : <>
          <h2>{term} is not on the list yet</h2>
          <p>Tell the desk you want it. The desk checks what is available and calls you within two working days.</p>
          <form onSubmit={send} noValidate={false}>
            <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hp" aria-hidden="true" />
            <div className="ub-seg" role="group" aria-label="You want to">
              <button type="button" aria-pressed={side === "Buy"} onClick={() => setSide("Buy")}>I want to buy</button>
              <button type="button" aria-pressed={side === "Sell"} onClick={() => setSide("Sell")}>I hold it and want to sell</button>
            </div>
            {!me && <div className="ub-two">
              <label>Your name<input required name="name" autoComplete="name" maxLength={120} /></label>
              <label>Mobile<input type="tel" required name="phone" placeholder="+91" autoComplete="tel" maxLength={40} /></label>
            </div>}
            <button className="ub-send" type="submit" disabled={busy}>{busy ? "Sending…" : `Ask the desk for ${term}`}</button>
            {me ? <p className="ub-fp">The desk replies to the details on your account{me.name ? `, ${me.name}` : ""}.</p>
              : <p className="ub-fp">The desk uses these details only to reply to this request. <a href="/legal">Privacy</a></p>}
            {err && <p className="ub-err" role="alert">{err}</p>}
          </form>
        </>}
      </div>}
    </div>
  );
}
