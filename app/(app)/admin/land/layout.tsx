import "@/components/land/land.css";
import { requireOwner } from "@/lib/land/server/session";
import { LandNav } from "@/components/land/LandNav";

export const dynamic = "force-dynamic";

/** Land Desk inside the desk admin: warehousing and industrial land. Desk members only (lib/land/server/session.ts). */
export default async function LandLayout({ children }: { children: React.ReactNode }) {
  await requireOwner();
  return (
    <div className="ld">
      <LandNav />
      <div className="ld-body">{children}</div>
    </div>
  );
}
