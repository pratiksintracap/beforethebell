"use client";
import { usePathname } from "next/navigation";
import { SUPER_ONLY_PAGES } from "@/lib/perm";

const GROUPS: [string, [string, string, string][]][] = [
  ["Desk", [
    ["/admin", "Overview", "M3 12l9-8 9 8M5 10v10h14V10"],
    ["/admin/board", "Deal pipeline", "M3 4h5v16H3zM10 4h5v10h-5zM17 4h4v6h-4z"],
    ["/admin/portfolio", "Portfolio companies", "M3 7h18v13H3zM8 7V4h8v3M3 12h18"],
    ["/admin/tasks", "Tasks", "M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"],
    ["/admin/reports", "Day report", "M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h6M10 8h2"],
    ["/admin/one-pager", "One-pager", "M4 4h16v16H4zM8 9h8M8 13h8M8 17h5"],
    ["/admin/offices", "Investors", "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"],
    ["/admin/invites", "Invite offices", "M4 4h16v16H4zM4 6l8 7 8-7"],
    ["/admin/partners", "Partners", "M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20a6 6 0 0 1 12 0M14 20a6 6 0 0 1 8-5.6"],
    ["/admin/ipo", "IPO book", "M3 17l6-6 4 4 8-8M15 7h6v6"],
    ["/admin/sellers", "Sellers", "M7 17l-4-4 4-4M3 13h13M17 7l4 4-4 4"],
    ["/admin/pipeline", "Investor pipeline", "M3 5h4v14H3zM10 5h4v9h-4zM17 5h4v5h-4z"],
    ["/admin/activity", "Requests and Q&A", "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"],
    ["/admin/tickets", "Support tickets", "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.9 4.9l4.3 4.3M14.8 14.8l4.3 4.3M14.8 9.2l4.3-4.3M4.9 19.1l4.3-4.3"],
    ["/admin/analyst", "AI analyst", "M12 3l1.8 4.9L19 9.7l-5.2 1.8L12 16.5l-1.8-5L5 9.7l5.2-1.8zM18.5 15l.9 2.4 2.4.9-2.4.9-.9 2.4-.9-2.4-2.4-.9 2.4-.9z"],
  ]],
  ["Content", [
    ["/admin/deals", "Deals", "M3 7h18M3 12h18M3 17h12"],
    ["/admin/after-the-bell", "After the Bell", "M3 21V9l9-6 9 6v12M8 21v-6h8v6M12 9v.01"],
    ["/admin/debt", "Debt desk", "M3 6h18v12H3zM3 10h18M7 15h4"],
    ["/admin/land", "Land Desk", "M3 20h18M5 20V10l7-5 7 5v10M9 20v-5h6v5"],
    ["/admin/sourcing", "Sourcing", "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5"],
    ["/admin/articles", "Articles", "M4 4h16v16H4zM8 8h8M8 12h8M8 16h5"],
  ]],
  ["Reach", [
    ["/admin/notify", "Notify offices", "M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"],
    ["/admin/emails", "Onboarding emails", "M22 6l-10 7L2 6M2 6h20v12H2z"],
    ["/admin/funnel", "Funnel and sources", "M3 4h18l-7 8v6l-4 2v-8z"],
    ["/admin/emailer", "Emailer results", "M4 19V5M4 19h16M8 15l4-5 3 3 5-7"],
  ]],
  ["System", [
    ["/admin/settings", "Settings", "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"],
    ["/admin/team", "Desk team", "M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM4 21a8 8 0 0 1 16 0M19 4l2 2-2 2"],
    ["/admin/log", "Audit log", "M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z"],
  ]],
];

export function AdminNav({ counts, full }: { counts: Record<string, number>; full: boolean }) {
  const path = usePathname() || "/admin";
  const on = (h: string) => (h === "/admin" ? path === "/admin" : path.startsWith(h));
  return (
    <nav className="side-nav adm-side-nav" aria-label="Desk admin">
      {GROUPS.map(([g, all]) => [g, full ? all : all.filter(([h]) => !SUPER_ONLY_PAGES.includes(h))] as const).filter(([, items]) => items.length).map(([g, items]) => (
        <div key={g} className="sn-group"><span className="sn-h">{g}</span>
          {items.map(([h, t, ic]) => (
            <a key={h} href={h} className="tabbtn-like" aria-current={on(h) ? "page" : undefined}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ic} /></svg><span>{t}</span>{counts[h] ? <em>{counts[h]}</em> : null}</a>))}
        </div>))}
    </nav>
  );
}
