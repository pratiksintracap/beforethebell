import type { SessionUser } from "@/lib/auth";
import { Mark } from "@/components/Mark";
import { DESK_EMAIL, GRIEVANCE } from "@/lib/site";
import { isDesk } from "@/lib/perm";
import { FOOT_LINKS, FOOT_LINE, MEMBER_FOOT, MEMBER_LINKS, FOOT_COMPANY, FOOT_DISCLAIMER, MORE_LINKS, TAB_ICONS } from "@/lib/shell";

const NAV = [
  ["/deals", "Primary"], ["/secondaries", "Secondary"], ["/articles", "Articles"], ["/how-it-works", "How it works"], ["/about", "About us"],
  ["/founders", "List your company"], ["/private-credit", "Raise debt"], ["/dashboard", "Dashboard"],
] as const;

/** What a signed-in person sees in the header: their product, not the marketing site. */
function productNav(user: SessionUser): (readonly [string, string])[] {
  if (isDesk(user)) return [["/admin", "Console"], ["/admin/board", "Deal pipeline"], ["/admin/debt", "Debt desk"], ["/admin/sourcing", "Sourcing"], ["/admin/tasks", "Tasks"], ["/deals", "Deals as investors see them"]];
  if (user.role === "promoter") return [["/founder", "My company"], ["/support", "Support"]];
  return [["/dashboard", user.office?.name ? "My office" : "Dashboard"], ["/deals", "Primary"], ["/secondaries", "Secondary"], ["/articles", "Articles"], ["/support", "Support"]];
}

export function Header({ user, unread = 0 }: { user: SessionUser | null; unread?: number }) {
  const nav = user ? productNav(user) : NAV;
  return (
    <header className={isDesk(user) ? "hdr" : "hdr ax-top"}>
      <div className="wrap in">
        <a className="logo" aria-label="Before the Bell home" href={user ? "/home" : "/"}><Mark />Before the Bell</a>
        <nav aria-label="Main">
          {nav.map(([h, t]) => <a key={h} href={h}>{t}</a>)}
        </nav>
        <div className="acts">
          <button type="button" className="iconbtn" id="shortlist-btn" aria-label="Your shortlist" title="Your shortlist" aria-expanded="false" aria-controls="shortlist">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3h10v14l-5-3.5L5 17z" /></svg><span className="badge" id="shortlist-count" hidden suppressHydrationWarning>0</span>
          </button>
          {user && (
            <a className="iconbtn" href="/notifications" aria-label={unread ? `${unread} unread notifications` : "Notifications"} title="Notifications">
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5a5 5 0 0 0-5 5v3.2L3.5 13.5h13L15 10.7V7.5a5 5 0 0 0-5-5zM8 16a2 2 0 0 0 4 0" /></svg>
              {unread > 0 && <span className="badge">{unread > 9 ? "9+" : unread}</span>}
            </a>)}
          <button type="button" className="iconbtn" id="theme-btn" aria-label="Switch light or dark" title="Light / dark">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path className="sun" d="M10 4.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM10 1v2M10 17v2M1 10h2M17 10h2M3.6 3.6l1.4 1.4M15 15l1.4 1.4M3.6 16.4L5 15M15 5l1.4-1.4" /><path className="moon" d="M16 12.5A7 7 0 0 1 7.5 4a7 7 0 1 0 8.5 8.5z" /></svg>
          </button>
          {user ? (
            <>
              {isDesk(user) && <a className="btn ghost sm hide-xs" href="/?site=1" title="See the public website as a visitor does">Public site</a>}
              <a className="btn ghost sm hide-xs" href="/logout">Sign out</a>
            </>
          ) : (
            <>
              <a className="btn ghost sm hide-xs" href="/login">Sign in</a>
              <a className="btn primary sm hide-xs" href="/register">Register</a>
            </>
          )}
          <div className="mnav">
            <button type="button" className="mnav-btn" aria-expanded="false" aria-controls="mnav-panel" aria-label="Open menu">
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 7 H20 M4 12 H20 M4 17 H20" /></svg>
            </button>
            <div id="mnav-panel" role="navigation" className="mnav-panel" aria-label="Site">
              {nav.map(([h, t]) => <a key={h} href={h}>{t}</a>)}
              {isDesk(user) && <a href="/?site=1">Public site</a>}
              {user && <a href="/notifications">Notifications{unread ? ` (${unread})` : ""}</a>}
              {user ? <a href="/logout">Sign out</a> : <><a href="/login">Sign in</a><a href="/register">Register</a></>}
              <button type="button" className="mnav-theme" data-theme-toggle=""><span className="to-dark">Dark mode</span><span className="to-light">Light mode</span><svg viewBox="0 0 20 20" aria-hidden="true"><path className="sun" d="M10 4.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM10 1v2M10 17v2M1 10h2M17 10h2M3.6 3.6l1.4 1.4M15 15l1.4 1.4M3.6 16.4L5 15M15 5l1.4-1.4" /><path className="moon" d="M16.5 12.5A7 7 0 0 1 7.5 3.5a7 7 0 1 0 9 9z" /></svg></button>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}

/** One line on every page; the links, company details and full disclaimer open on a tap. */
export function Footer({ user = null }: { user?: SessionUser | null }) {
  const links = user ? MEMBER_FOOT : FOOT_LINKS;
  return (
    <footer className="ax-foot">
      <div className="wrap">
        <p>{FOOT_LINE}</p>
        <details><summary>{user ? "Company and legal details" : "More pages and legal details"}</summary>
          <nav aria-label="Footer">{links.map(([h, t]) => <a key={h} href={h}>{t}</a>)}<a href="#" data-show-disclaimer="">Disclaimer</a><a href={`mailto:${DESK_EMAIL}`}>{DESK_EMAIL}</a></nav>
          <p>{FOOT_COMPANY} Grievance officer: {GRIEVANCE.name}, <a href={`mailto:${GRIEVANCE.email}`}>{GRIEVANCE.email}</a>.</p>
          <p>{FOOT_DISCLAIMER}</p>
        </details>
      </div>
    </footer>
  );
}

/** Static HTML inside a <main>, ported from the original pages. */
export function Html({ html, as = "main", className }: { html: string; as?: "main" | "div" | "section"; className?: string }) {
  const T = as;
  return <T className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** The tab bar. Investors, founders and visitors always have it: along the bottom on a phone, down the side on a computer.
 *  The desk gets its own four tabs (Today, Pipeline, Investors, Tasks); investors get Home, Deals, Alerts and Account.
 *  The desk sees its tabs only when Before the Bell runs as an installed app. */
export function AppBar({ user, unread = 0 }: { user: SessionUser | null; unread?: number }) {
  if (!isDesk(user)) return <SideBar user={user} unread={unread} />;
  const I = (d: string) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
  const tabs: [string, string, string, number?][] = [
    ["/desk", "Today", "M4 11 12 4l8 7v9h-5v-6H9v6H4z"],
    ["/desk/pipeline", "Pipeline", "M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v5h-4z"],
    ["/desk/investors", "Investors", "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.8-3.6 3.5-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.8c1.9.7 3.2 2.4 3.5 5.2"],
    ["/desk/tasks", "Tasks", "M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"],
  ];
  return (
    <nav className="appbar" aria-label="App" style={{ gridTemplateColumns: `repeat(${tabs.length},1fr)` }}>
      {tabs.map(([h, t, d, n]) => <a key={h} href={h}>{I(d)}<span>{t}</span>{n ? <i className="appbar-badge">{n > 9 ? "9+" : n}</i> : null}</a>)}
    </nav>
  );
}

type Tab = { href: string; label: string; icon: string; also?: string; badge?: number };

/** The same bar for everyone who is not on the desk (styled as .ax-nav in app/shell.css). */
function SideBar({ user, unread }: { user: SessionUser | null; unread: number }) {
  const bell = { href: "/notifications", label: "Alerts", icon: TAB_ICONS.bell, badge: unread };
  const tabs: Tab[] = !user ? [
    { href: "/", label: "Home", icon: TAB_ICONS.home },
    { href: "/deals", label: "Primary", icon: TAB_ICONS.deals },
    { href: "/secondaries", label: "Secondary", icon: TAB_ICONS.second },
    { href: "/founders", label: "Promoters", icon: TAB_ICONS.chart, also: "/raise /sell" },
    { href: "/register", label: "Register", icon: TAB_ICONS.join, also: "/login /forgot /reset" },
  ] : user.role === "promoter" ? [
    { href: "/founder", label: "Company", icon: TAB_ICONS.home }, bell, { href: "/support", label: "Support", icon: TAB_ICONS.help },
  ] : [
    { href: "/dashboard", label: "Home", icon: TAB_ICONS.home },
    { href: "/deals", label: "Primary", icon: TAB_ICONS.deals, also: "/room /nda" },
    { href: "/secondaries", label: "Secondary", icon: TAB_ICONS.second },
    bell,
    { href: "/dashboard#Team", label: "Account", icon: TAB_ICONS.join, also: "/support" },
  ];
  return (
    <nav className="appbar ax-nav" aria-label="Main" style={{ ["--tabs" as string]: tabs.length }}>
      <a className="ax-logo" href={user ? "/home" : "/"}><Mark />Before the Bell</a>
      {tabs.map((t) => <a key={t.href} href={t.href} data-also={t.also}><svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: t.icon }} /><span>{t.label}</span>{t.badge ? <i className="appbar-badge">{t.badge > 9 ? "9+" : t.badge}</i> : null}</a>)}
      <div className="ax-more">{(!user ? MORE_LINKS : user.role === "promoter" ? [["/logout", "Sign out"]] : MEMBER_LINKS).map(([h, t]) => <a key={h} href={h}>{t}</a>)}</div>
    </nav>
  );
}

/** Lights the current tab before the page paints (the longest matching path wins). */
export const APPBAR_CURRENT = `(function(){function run(){try{var p=location.pathname.replace(/^\\/desk\\/deals(\\/|$)/,"/desk/pipeline/"),sh=document.querySelector("main[data-shelf]"),b=null,l=-1;if(sh)p=sh.dataset.shelf;document.querySelectorAll(".appbar>a:not(.ax-logo)").forEach(function(a){[a.getAttribute("href").split("#")[0]].concat((a.dataset.also||"").split(" ")).forEach(function(h){if(h&&(p===h||p.indexOf(h+"/")===0)&&h.length>l){b=a;l=h.length}})});if(p==="/dashboard"&&/^#(Team|Support)$/.test(location.hash))b=document.querySelector('.ax-nav>a[href="/dashboard#Team"]')||b;document.querySelectorAll(".appbar>a[aria-current]").forEach(function(a){if(a!==b)a.removeAttribute("aria-current")});if(b)b.setAttribute("aria-current","page");document.querySelectorAll(".ax-more>a").forEach(function(a){var h=a.getAttribute("href");if(!b&&(p===h||p.indexOf(h+"/")===0))a.setAttribute("aria-current","page");else a.removeAttribute("aria-current")})}catch(e){}}run();if(location.pathname==="/dashboard"){addEventListener("hashchange",run);document.addEventListener("click",function(){setTimeout(run,60)})}})()`;
