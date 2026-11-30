import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/land/server/session";
import { getDeal } from "@/lib/land/server/deals";
import { NotFoundError } from "@/lib/land/server/actors";
import { Tabs } from "@/components/land/ui";
import { DealHeader } from "./DealHeader";
import { Overview } from "./tabs/Overview";
import { Parcels } from "./tabs/Parcels";
import { Title } from "./tabs/Title";
import { MapTab } from "./tabs/MapTab";
import { Documents } from "./tabs/Documents";
import { Vetting } from "./tabs/Vetting";
import { Pitches } from "./tabs/Pitches";
import { Outputs } from "./tabs/Outputs";
import { Chasers } from "./tabs/Chasers";
import { Activity } from "./tabs/Activity";
import { requireDesk } from "@/lib/auth";
import { deskDeal } from "@/lib/desk";
import { withContext } from "@/lib/land/db";
import { syncDeskDeal } from "@/lib/land/server/link";
import { DeskWorkspace } from "@/components/DeskWorkspace";

export default async function DealPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const me = await requireOwner();
  const { id } = await params;
  const { tab = "overview" } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const v = await getDeal(me, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const red = v.checks.filter((c) => c.status === "red").length;
  // The deal's row on the desk pipeline (owner, tasks, notes); made on first visit for a deal that has none yet.
  const deskId = await withContext({ role: "owner", userId: me.userId }, (tx) => syncDeskDeal(tx, id));
  const tabs = [
    { key: "overview", label: "Overview" },
    { key: "desk", label: "Owner, tasks and notes" },
    { key: "vetting", label: "Vetting", count: red || undefined },
    { key: "parcels", label: "Survey nos. & owners", count: v.parcels.length },
    { key: "title", label: "Title chain" },
    { key: "map", label: "Map" },
    { key: "documents", label: "Documents", count: v.documents.length },
    { key: "chasers", label: "Chasers", count: v.chasers.filter((c) => c.status === "open" || c.status === "requested").length || undefined },
    { key: "pitches", label: "Funds", count: v.pitches.length || undefined },
    { key: "outputs", label: "Outputs", count: v.outputs.length || undefined },
    { key: "activity", label: "Activity" },
  ];
  const base = `/admin/land/deals/${id}`;
  return (
    <>
      <DealHeader v={v} />
      <Tabs base={base} tabs={tabs} current={tab} />
      {tab === "overview" && <Overview v={v} me={me} />}
      {tab === "desk" && <DeskTab deskId={deskId ?? null} back={`${base}?tab=desk`} />}
      {tab === "vetting" && <Vetting v={v} />}
      {tab === "parcels" && <Parcels v={v} />}
      {tab === "title" && <Title v={v} />}
      {tab === "map" && <MapTab v={v} me={me} />}
      {tab === "documents" && <Documents v={v} />}
      {tab === "chasers" && <Chasers v={v} />}
      {tab === "pitches" && <Pitches v={v} me={me} />}
      {tab === "outputs" && <Outputs v={v} />}
      {tab === "activity" && <Activity v={v} />}
    </>
  );
}

async function DeskTab({ deskId, back }: { deskId: number | null; back: string }) {
  const me = await requireDesk();
  const d = deskId ? await deskDeal(deskId) : null;
  if (!d) return <p className="empty">This deal is not on the desk pipeline yet.</p>;
  return (
    <div className="ld-desk">
      <p className="small muted">The deal&apos;s row on the <a href="/admin/board?kind=land">desk pipeline</a>: who runs it, its tasks (with the 9 AM reminder) and desk notes. The stage follows Land Desk&apos;s stage.</p>
      <DeskWorkspace d={d} me={me} back={back} />
    </div>
  );
}
