import Link from "next/link";
import { requireOwner } from "@/lib/land/server/session";
import { openChasers } from "@/lib/land/server/chasers";
import { DOC_LABEL, type DocType } from "@/lib/land/server/documents";
import { Badge, date } from "@/components/land/ui";

export default async function ChasersPage() {
  const me = await requireOwner();
  const rows = await openChasers(me);
  const byDeal = new Map<string, { name: string; id: string; items: typeof rows }>();
  for (const r of rows) {
    const g = byDeal.get(r.c.dealId) ?? { name: r.dealName, id: r.c.dealId, items: [] };
    g.items.push(r);
    byDeal.set(r.c.dealId, g);
  }
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Chasers</h1>
          <p className="muted">{rows.length} documents open across {byDeal.size} deals. Drafts to copy are on each deal&apos;s Chasers tab.</p>
        </div>
      </div>
      {byDeal.size === 0 && <div className="empty">Nothing to chase.</div>}
      {[...byDeal.values()].map((g) => (
        <section className="panel" key={g.id}>
          <h2><Link href={`/admin/land/deals/${g.id}?tab=chasers`}>{g.name}</Link></h2>
          <ul className="xref">
            {g.items.map(({ c }) => (
              <li key={c.id}>
                {DOC_LABEL[c.docType as DocType]}{c.surveyNo ? ` — ${c.surveyNo}` : ""} <span className="small muted">from {c.askFrom ?? "broker"}{c.promisedOn ? `, promised ${date(c.promisedOn)}` : ""}</span> <Badge status={c.status} label={c.status === "open" ? "to ask" : "asked"} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
