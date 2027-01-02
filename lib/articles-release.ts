import { and, eq } from "drizzle-orm";
import type { DB } from "@/lib/db";
import { articles, settings } from "@/db/schema";
import { SEED_ARTICLES } from "@/lib/seed-articles";

const KEY = "articles_release_2026_12_26";

/** Once (26 Dec 2026, at Pratik's request): the articles drafted since mid-November go live on their dates. Only ones
 *  still in draft are touched, so nothing the desk has published, edited live or deleted changes. */
export async function releaseArticles(db: DB) {
  if ((await db.select().from(settings).where(eq(settings.key, KEY))).length) return;
  for (const x of SEED_ARTICLES) {
    if (x.publishedAt < "2026-11-13") continue;
    await db.update(articles).set({ published: true, publishedAt: new Date(x.publishedAt), body: x.body, updatedAt: new Date() })
      .where(and(eq(articles.slug, x.slug), eq(articles.published, false)));
  }
  await db.insert(settings).values({ key: KEY, value: "done" }).onConflictDoNothing();
}

const KEY_JAN = "articles_release_2027_01_02";
const JAN = ["grey-market-premium-sebi-warning-pre-ipo-investor"];

/** Once (2 Jan 2027, at Pratik's request): the article drafted for 31 December goes live on its date. Touched only
 *  if it is still a draft. The 2 January article ships published with the seed. */
export async function releaseJan2027(db: DB) {
  if ((await db.select().from(settings).where(eq(settings.key, KEY_JAN))).length) return;
  for (const x of SEED_ARTICLES) {
    if (!JAN.includes(x.slug)) continue;
    await db.update(articles).set({ published: true, publishedAt: new Date(x.publishedAt), body: x.body, updatedAt: new Date() })
      .where(and(eq(articles.slug, x.slug), eq(articles.published, false)));
  }
  await db.insert(settings).values({ key: KEY_JAN, value: "done" }).onConflictDoNothing();
}
