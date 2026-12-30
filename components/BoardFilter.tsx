"use client";
import { useEffect, useState } from "react";

// The search box and the filter above the price board on /secondaries. The rows are written by the server (lib/secondaries
// boardHtml), so the page reads the same without script; this only hides the rows that do not match.
export default function BoardFilter({ groups, total }: { groups: [string, string][]; total: number }) {
  const [q, setQ] = useState("");
  const [g, setG] = useState("");
  useEffect(() => {
    const s = q.trim().toLowerCase();
    let shown = 0;
    document.querySelectorAll<HTMLElement>("#ub-rows > li").forEach((r) => {
      const ok = (!g || r.dataset.g === g) && (!s || (r.dataset.n ?? "").includes(s));
      r.hidden = !ok;
      if (ok) shown++;
    });
    const none = document.getElementById("ub-none");
    if (none) none.hidden = shown > 0;
  }, [q, g]);
  return (
    <div className="ub-find">
      <label className="ub-search">
        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="m13.2 13.2 3.6 3.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${total} companies`} aria-label="Search a company" autoComplete="off" />
      </label>
      <div className="ub-chips" role="group" aria-label="Show one kind of company">
        <button type="button" aria-pressed={!g} onClick={() => setG("")}>All</button>
        {groups.map(([id, label]) => <button key={id} type="button" aria-pressed={g === id} onClick={() => setG(g === id ? "" : id)}>{label}</button>)}
      </div>
    </div>
  );
}
