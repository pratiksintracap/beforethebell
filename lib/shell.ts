// Words and icons shared by the bars and footers of every page outside the desk (components/Chrome.tsx, lib/home-app.ts).
export const TAB_ICONS = {
  home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
  deals: '<rect x="4" y="5" width="16" height="6" rx="2"/><rect x="4" y="14" width="16" height="6" rx="2"/>',
  second: '<path d="M4 8h14l-4-4M20 16H6l4 4"/>',
  how: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.5 6H15a3.5 3.5 0 0 1 0 7H9a3.5 3.5 0 0 0 0 5h6.5"/>',
  chart: '<path d="M4 20h16M7 20v-7M12 20V6M17 20v-10"/>',
  notes: '<path d="M6 4h12v16H6zM9 8.5h6M9 12h6M9 15.5h3"/>',
  join: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20c1-4 4-6 7.5-6s6.5 2 7.5 6"/>',
  bell: '<path d="M12 3a5 5 0 0 0-5 5v3.5L5 15h14l-2-3.5V8a5 5 0 0 0-5-5zM10 18a2 2 0 0 0 4 0"/>',
  help: '<path d="M4 5h16v11H10l-4 4v-4H4zM9 10.5h6"/>',
};
/** Under the tabs on a computer. */
export const MORE_LINKS: [string, string][] = [["/articles", "Articles"], ["/how-it-works", "How it works"], ["/about", "About us"], ["/private-credit", "Raise debt"], ["/app", "Get the app"]];
export const FOOT_LINKS: [string, string][] = [["/how-it-works", "How it works"], ["/about", "About us"], ["/founders", "List your company"], ["/raise", "Raise before an IPO"], ["/sell", "Sell pre-IPO shares"], ["/private-credit", "Debt for companies"], ["/partners", "Partners"],
  ["/articles", "Articles"], ["/ipo-calendar", "IPO calendar"], ["/pre-ipo-investing", "Pre-IPO investing guide"], ["/app", "Get the app"], ["/legal", "Terms and privacy"]];
export const FOOT_COMPANY = "Operated by SintraCap Advisors LLP (LLPIN ACL-6334), 602 Lodha Supremus, Lower Parel, Mumbai 400013. Registered office: B/3501, World View, Lodha World Towers, S.B. Marg, Lower Parel, Mumbai 400013.";
export const FOOT_DISCLAIMER = "Before the Bell is a deal desk. It is not a stock exchange, trading platform, broker, merchant banker or investment adviser, and is not registered with SEBI. Nothing on this website is an offer or invitation to subscribe for or buy securities. Any offer is made privately, only to identified investors, through a private placement offer letter or a share purchase agreement under the Companies Act, 2013. Unlisted investments are illiquid, may not list on the expected timeline or at all, and can lose their entire value.";
export const FOOT_LINE = "SintraCap Advisors LLP. Not registered with SEBI. Unlisted shares can lose their entire value.";
export const MEMBER_FOOT: [string, string][] = [["/support", "Support"], ["/articles", "Articles"], ["/legal", "Terms and privacy"], ["/app", "Get the app"]];
/** Under the tabs once an investor signs in. */
export const MEMBER_LINKS: [string, string][] = [["/articles", "Articles"], ["/support", "Support"], ["/app", "Get the app"], ["/logout", "Sign out"]];
