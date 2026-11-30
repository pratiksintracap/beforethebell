"use client";
import { usePathname } from "next/navigation";

const LINKS = [
  ["/admin/land/deals", "Deals"],
  ["/admin/land/intake", "Intake"],
  ["/admin/land/chasers", "Chasers"],
  ["/admin/land/funds", "Funds and buyers"],
  ["/admin/land/intel", "Intelligence"],
  ["/admin/land/settings", "Settings"],
] as const;

export function LandNav() {
  const path = usePathname() || "";
  return (
    <nav className="ld-tabs" aria-label="Land Desk">
      <b>Land Desk</b>
      {LINKS.map(([h, t]) => <a key={h} href={h} aria-current={path.startsWith(h) ? "page" : undefined}>{t}</a>)}
    </nav>
  );
}
