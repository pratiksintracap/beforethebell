import Link from "next/link";
import { requireOwner } from "@/lib/land/server/session";
import { listFunds, PITCH_LABEL } from "@/lib/land/server/intel";
import { ActionForm } from "@/components/land/ActionForm";
import { addFundAction } from "./actions";

export default async function FundsPage() {
  const me = await requireOwner();
  const funds = await listFunds(me);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Funds</h1>
          <p className="muted">Buyers, their buy-boxes and contacts. Every deal is matched against these.</p>
        </div>
      </div>
      <section className="panel">
        <table>
          <thead><tr><th>Fund</th><th>Buy-box</th><th>Contacts</th><th>Deals pitched</th></tr></thead>
          <tbody>
            {funds.map((f) => {
              const b = f.buyBox;
              const box = [b.minAcres != null && `${b.minAcres}+ ac`, b.corridors?.length && b.corridors.join(", "), b.needsIndustrialZone && "industrial zone", b.needsNa && "NA"].filter(Boolean).join(" · ");
              const passed = f.pitches.filter((p) => p.p.stage === "passed").length;
              return (
                <tr key={f.id}>
                  <td><Link href={`/admin/land/funds/${f.id}`}>{f.name}</Link></td>
                  <td className="small">{box || <span className="muted">not entered</span>}</td>
                  <td>{f.contacts.length}</td>
                  <td className="small">{f.pitches.length ? `${f.pitches.length}${passed ? ` (${passed} passed)` : ""} · latest ${f.pitches[0].dealName}: ${PITCH_LABEL[f.pitches[0].p.stage as keyof typeof PITCH_LABEL]}` : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <ActionForm action={addFundAction} className="compact" >
          <label>New fund<input name="name" required /></label>
          <label>Website<input name="website" type="url" placeholder="https://" /></label>
          <div><button type="submit">Add fund</button></div>
        </ActionForm>
      </section>
    </>
  );
}
