import type { Metadata } from "next";
import { pageMeta, videoLd, ld } from "@/lib/seo";
import { listDeals, listUpcoming } from "@/lib/deals";
import { listArticles, artDate, artHref } from "@/lib/articles";
import { listSecondaries } from "@/lib/secondaries";
import { OBJ_SCRIPT } from "@/lib/obj3d";
import { homeApp, HOME_SCRIPT } from "@/lib/home-app";

export const metadata: Metadata = pageMeta({ path: "/", absoluteTitle: true, title: "Before the Bell · Pre-IPO deals in India’s next listings, vetted",
  description: "Pre-IPO rounds in profitable, IPO-bound Indian companies for family offices, funds and qualified investors. Vetted before you see them; we invest in every primary round." });

export default async function Home() {
  const [deals, upcoming, arts, secondaries] = await Promise.all([listDeals(), listUpcoming(), listArticles(6), listSecondaries()]);
  const notes = arts.map((a) => ({ date: artDate(a.publishedAt), href: artHref(a), title: a.title, external: !!a.externalUrl }));
  return <>
    <div className="bx" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: homeApp(deals, upcoming, notes, secondaries) }} />
    <script dangerouslySetInnerHTML={{ __html: HOME_SCRIPT + OBJ_SCRIPT }} />
    <script type="application/ld+json" dangerouslySetInnerHTML={ld(videoLd())} />
  </>;
}
