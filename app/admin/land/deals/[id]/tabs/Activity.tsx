import type { DealView } from "@/lib/land/server/deals";
import { dateTime } from "@/components/land/ui";

export function Activity({ v }: { v: DealView }) {
  return (
    <section className="panel">
      <h2>Activity</h2>
      {v.activity.length === 0 ? (
        <p className="muted">Nothing yet.</p>
      ) : (
        <table>
          <tbody>
            {v.activity.map((a) => (
              <tr key={a.id}>
                <td className="small muted" style={{ whiteSpace: "nowrap" }}>{dateTime(a.at)}</td>
                <td className="small">{a.actor === "agent" ? "Claude" : a.actor === "owner" ? "You" : a.actor}</td>
                <td>{a.action.replace(/[._]/g, " ")}</td>
                <td className="small muted">{summary(a.details)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function summary(d: unknown): string {
  if (!d || typeof d !== "object") return "";
  return Object.entries(d as Record<string, unknown>)
    .filter(([k, v]) => v != null && v !== "" && !/id$/i.test(k) && typeof v !== "object")
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(" · ")
    .slice(0, 200);
}
