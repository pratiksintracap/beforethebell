import Link from "next/link";
import type { Status } from "@/lib/land/server/vetting/catalogue";

export { formatINR as inr, formatAcres as acres, formatHR as hr } from "@/lib/land/units";

export function Dot({ status }: { status: Status | string }) {
  return <span className={`dot ${status}`} aria-label={status} />;
}

const VERDICT: Record<string, string> = { green: "All clear", amber: "Open items", red: "Red flag" };
export function Verdict({ status }: { status: Status }) {
  return (
    <span className={`verdict ${status}`}>
      <Dot status={status} /> {VERDICT[status]}
    </span>
  );
}

export function Counts({ counts }: { counts: Record<Status, number> }) {
  return (
    <span className="counts" title="Checklist: green / amber / red">
      <span><Dot status="green" />{counts.green}</span>
      <span><Dot status="amber" />{counts.amber}</span>
      <span><Dot status="red" />{counts.red}</span>
    </span>
  );
}

const TONE: Record<string, string> = {
  token_paid: "ok", registered: "ok", agreed: "ok", consented: "ok", granted: "ok", done: "ok", received: "ok", closed: "ok", fits: "ok",
  in_talks: "warn", applied: "warn", requested: "warn", open: "warn", check: "warn", nda: "warn", im_sent: "warn", site_visit: "warn", loi: "warn", term_sheet: "warn",
  holdout: "bad", refused: "bad", disputed: "bad", passed: "bad", dropped: "bad", outside: "bad", not_available: "bad",
};
export function Badge({ status, label }: { status: string; label?: string }) {
  return <span className={`badge ${TONE[status] ?? "idle"}`}>{label ?? status.replace(/_/g, " ")}</span>;
}

export function Tabs({ base, tabs, current }: { base: string; tabs: { key: string; label: string; count?: number }[]; current: string }) {
  return (
    <nav className="tabs" aria-label="Sections">
      {tabs.map((t) => (
        <Link key={t.key} href={t.key === tabs[0].key ? base : `${base}?tab=${t.key}`} className={t.key === current ? "on" : ""} aria-current={t.key === current ? "page" : undefined}>
          {t.label}
          {t.count != null ? <span className="muted"> {t.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

export function date(d: Date | string | null | undefined) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
}

export function dateTime(d: Date | string | null | undefined) {
  if (!d) return "—";
  return new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
}

export const label = (s: string | null | undefined) => (s ? s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "—");
