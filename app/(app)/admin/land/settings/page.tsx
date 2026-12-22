import { requireOwner } from "@/lib/land/server/session";
import { buildDigest } from "@/lib/land/server/digest";
import { ActionForm } from "@/components/land/ActionForm";
import { sendDigestAction } from "./actions";

export default async function SettingsPage() {
  const me = await requireOwner();
  const digest = await buildDigest(me);
  return (
    <>
      <div className="page-head"><div><h1>Settings</h1></div></div>
      <section className="panel">
        <h2>Account</h2>
        <dl className="facts">
          <dt>Signed in as</dt><dd>{me.name} · {me.email}</dd>
          <dt>Sign-in</dt><dd>Your Before the Bell desk login. Every desk member (super admin or analyst) can work land deals.</dd>
          <dt>Data</dt><dd>Land deals, parcels, owners and files live in Before the Bell&apos;s database, desk only. No investor page reads them.</dd>
        </dl>
      </section>
      <section className="panel">
        <h2>Monday digest</h2>
        <p className="small muted">Sent every Monday at 9:00 AM IST to the super admins. This is what it would say today:</p>
        <pre className="draft">{digest.text}</pre>
        <ActionForm action={sendDigestAction} className="actions"><button className="secondary" type="submit">Send it now</button></ActionForm>
      </section>
      <section className="panel">
        <h2>How Claude adds work</h2>
        <p className="small">
          Send WhatsApp exports, 7/12s or KMLs to Claude in chat. Claude reads and translates them and files everything against the right
          deal through the desk assistant&apos;s sealed exchange, logged as &quot;Claude&quot; in each deal&apos;s activity.
        </p>
      </section>
    </>
  );
}
