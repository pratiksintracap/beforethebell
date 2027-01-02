import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { leads } from "@/db/schema";
import { readBody, str, jerr } from "@/lib/http";
import { notifyDesk } from "@/lib/notify";
import { allowIp, isBot, TOO_MANY } from "@/lib/rate";
import { getUser } from "@/lib/auth";
import { readSource } from "@/lib/track";

// Public intake forms post here: founders (/founders), holders who want to sell (/sell) and would-be partners (/partners), the debt desk's access requests (/private-credit),
// and enquiries on a secondary name (/secondaries/<name>-unlisted-shares).
const KINDS: Record<string, string> = { founder: "New company lead", seller: "New sell request", partner: "New partner application", credit: "Debt desk access request", secondary: "New secondary enquiry" };

export async function POST(req: NextRequest) {
  const { data } = await readBody(req);
  if (isBot(data)) return NextResponse.json({ ok: true });
  if (!(await allowIp("lead", 6, 3600))) return jerr(TOO_MANY, 429);
  const kind = KINDS[str(data.kind, 20)] ? str(data.kind, 20) : "founder";
  // A signed-in investor asks in one tap: their name and contact come from their account, not from the form.
  const me = data.name || data.email || data.phone ? null : await getUser().catch(() => null);
  if (me) { data.name = me.name ?? ""; data.email = me.email ?? ""; data.phone = me.phone ?? ""; if (me.office?.name) data.office = me.office.name; }
  const name = str(data.name, 120), email = str(data.email, 200), phone = str(data.phone, 40);
  if (!name || (!email && !phone)) return jerr("Please give your name and an email or mobile number.");
  const rest: Record<string, string> = {};
  for (const [k, v] of Object.entries(data)) if (!["name", "email", "phone", "entity", "website", "kind"].includes(k)) rest[k] = str(v, k === "report" ? 3000 : 1000);
  // Which emailer or post brought this visitor, if any, so the desk can tell what an emailer produced.
  const src = await readSource().catch(() => null);
  if (src?.c) { rest.campaign = src.c; if (src.t) rest.link = src.t; }
  const db = await getDb();
  await db.insert(leads).values({ kind, name, company: str(data.entity, 200) || null, email: email || null, phone: phone || null, data: rest });
  await notifyDesk({ title: `${KINDS[kind]}: ${str(data.entity, 200) || name}`, body: `${name} · ${email} · ${phone}`, link: "/admin/activity#leads" });
  return NextResponse.json({ ok: true });
}
