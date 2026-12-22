import { requireOwner } from "@/lib/land/server/session";
import { ActionForm } from "@/components/land/ActionForm";
import { PendingButton } from "@/components/land/PendingButton";
import { createDealAction } from "../actions";
import { DealFields } from "../DealFields";
import { listBrokers } from "@/lib/land/server/intel";

export default async function NewDealPage() {
  const me = await requireOwner();
  const brokers = await listBrokers(me);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>New deal</h1>
          <p className="muted">Leave anything unknown blank. The name defaults to RE · Corridor-Village-Acres.</p>
        </div>
      </div>
      <section className="panel">
        <ActionForm action={createDealAction} className="compact">
          <DealFields brokers={brokers.map((b) => ({ id: b.id, name: b.name }))} />
          <div className="wide actions">
            <PendingButton pendingText="Creating…">Create deal</PendingButton>
          </div>
        </ActionForm>
      </section>
    </>
  );
}
