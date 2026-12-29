import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import "./shell.css";
import "./light.css";
import { AppPromo, InstallGuide } from "@/components/AppPromo";
import { listDeals, publicData } from "@/lib/deals";
import { content } from "@/lib/content";
import { SITE_URL } from "@/lib/site";
import { getSettings } from "@/lib/settings";
import { orgLd, ld } from "@/lib/seo";

// No per-request work here: the public marketing pages under app/(site) are cached and rebuilt every few minutes.
// Who is signed in is read by app/(app)/layout.tsx, which renders the header, footer and app bar for the product.

const DESC = "Pre-IPO rounds in profitable, IPO-bound Indian companies for family offices, funds and qualified investors. Vetted before you see them.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Before the Bell · A front-row seat to India’s next listings", template: "%s · Before the Bell" },
  description: DESC,
  icons: { icon: [{ url: "/favicon.ico", sizes: "any" }, { url: "/favicon-32.png", type: "image/png", sizes: "32x32" }], apple: "/apple-touch-icon.png" },
  manifest: "/site.webmanifest",
  alternates: { types: { "application/rss+xml": [{ url: "/articles/feed.xml", title: "Before the Bell · Articles" }] } },
  formatDetection: { telephone: false },
  appleWebApp: { capable: true, title: "Before the Bell", statusBarStyle: "black-translucent" },
  openGraph: { type: "website", siteName: "Before the Bell", locale: "en_IN", title: "Before the Bell · A front-row seat to India’s next listings", description: DESC,
    images: [{ url: "/og.jpg", width: 1200, height: 630, alt: "Before the Bell: a front-row seat to India’s next listings." }] },
  twitter: { card: "summary_large_image", images: ["/og.jpg"] },
};
export const viewport: Viewport = { themeColor: "#0b1730", width: "device-width", initialScale: 1, viewportFit: "cover" };

// The site opens light for everyone, whatever the device is set to; dark is only what a visitor picks with the theme button.
// In the installed app a signed-in member (the readable pr_in hint from the middleware) is sent from the public pages to
// the dashboard. A visitor who is not signed in stays on them: Home and Promoters are tabs in the visitor's bar.
const THEME = `try{var t=JSON.parse(localStorage.getItem("ud_theme")||"null");if(t)document.documentElement.setAttribute("data-theme",t)}catch(e){}
try{var nat=/BeforeTheBellApp/.test(navigator.userAgent);if(nat){document.documentElement.classList.add("is-native");var vt=document.createElement("style");vt.textContent="@view-transition{navigation:auto}";document.head.appendChild(vt);document.addEventListener("DOMContentLoaded",function(){var m=document.querySelector("meta[name=viewport]");if(m&&!/maximum-scale/.test(m.content))m.content+=",maximum-scale=1,user-scalable=no"})}if(nat||matchMedia("(display-mode: standalone)").matches||navigator.standalone===true){document.documentElement.classList.add("is-app");var p=location.pathname;if(/(?:^|; )pr_in=1/.test(document.cookie)&&(p==="/"||p==="/app"||p==="/how-it-works"||p==="/about"||p==="/founders"||p==="/webinars"))location.replace("/dashboard")}}catch(e){}`;

const FONTS = ["plex-400", "plex-600", "source-serif-4-latin-600-normal"];

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [deals, st] = await Promise.all([listDeals(), getSettings()]);
  const data = JSON.stringify(publicData(deals)).replace(/</g, "\\u003c");
  return (
    <html lang="en-IN" data-theme="light" suppressHydrationWarning>
      <head>
        {/* The three fonts every page opens with, fetched alongside the styles so text never redraws in a second font. */}
        {FONTS.map((f) => <link key={f} rel="preload" href={`/fonts/${f}.woff2`} as="font" type="font/woff2" crossOrigin="anonymous" />)}
        <script dangerouslySetInnerHTML={{ __html: THEME }} /><script type="application/ld+json" dangerouslySetInnerHTML={ld(orgLd())} /></head>
      <body data-user="">
        {st.announcement && (
          <div className="annc"><div className="wrap">{st.announcementLink ? <a href={st.announcementLink}>{st.announcement} <span aria-hidden="true">→</span></a> : st.announcement}</div></div>)}
        {children}
        <div className="ap-smart"><AppPromo variant="bar" text="Install it on your phone. Opens straight to your dashboard." /></div>
        <InstallGuide />
        <script id="ud-data" type="application/json" dangerouslySetInnerHTML={{ __html: data }} />
        <div dangerouslySetInnerHTML={{ __html: content("drawer") }} />
        <div dangerouslySetInnerHTML={{ __html: content("disclaimer") }} />
        <Script src="/js/site.js?v=59" strategy="afterInteractive" />
        <Script id="app-bridge" strategy="afterInteractive">{`if(/BeforeTheBellApp/.test(navigator.userAgent)){var s=document.createElement("script");s.src="/js/app-bridge.js?v=2";document.body.appendChild(s)}`}</Script>
        <Analytics />
      </body>
    </html>
  );
}
