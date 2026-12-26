import type { Metadata } from "next";
import { pageMeta, videoLd, ld } from "@/lib/seo";
import { content } from "@/lib/content";
import { listDeals, listUpcoming } from "@/lib/deals";
import { homeShelfHtml, homeComingHtml } from "@/lib/render";
import { Html } from "@/components/Chrome";
import { listArticles, artDate, artHref } from "@/lib/articles";
import { esc } from "@/lib/render";
import { COVERAGE, PRESS_PUBLIC } from "@/lib/press";

export const metadata: Metadata = pageMeta({ path: "/", absoluteTitle: true, title: "Before the Bell · Pre-IPO deals in India’s next listings, vetted",
  description: "Pre-IPO rounds in profitable, IPO-bound Indian companies for family offices, funds and qualified investors. Vetted before you see them; we invest in every one." });

// Rendered for a visitor and cached (see app/(site)/layout.tsx): signed-in people are sent to /home by the middleware.
export default async function Home() {
  const deals = await listDeals();
  const arts = await listArticles(3);
  const items = arts.map((a) => `<li><span class="mono">${esc(artDate(a.publishedAt))}</span><a class="feedart" href="${esc(artHref(a))}"${a.externalUrl ? ' target="_blank" rel="noopener"' : ""}>${esc(a.title)}</a></li>`).join("");
  const upcoming = await listUpcoming();
  let html = content("home").replace("<!--SHELF-->", homeShelfHtml(deals)).replace("<!--COMING-->", homeComingHtml(upcoming)).replace("<!--NEWS-->", items);
  // "As featured in" after the hero, only once there is coverage to show (see lib/press.ts).
  if (PRESS_PUBLIC && COVERAGE.length) html = html.replace("</section>", `</section><section class="press-strip"><div class="wrap"><span class="k">As featured in</span>${COVERAGE.slice(0, 6).map((c) => `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.outlet)}</a>`).join("")}</div></section>`);
  return <><Html html={html} /><script type="application/ld+json" dangerouslySetInnerHTML={ld(videoLd())} /></>;
}
