import { test } from "node:test";
import assert from "node:assert/strict";
import { linkCode, personalise, sendEmailer } from "../lib/emailer";

test("each recipient's email carries their greeting and their own link code", () => {
  const html = '<p>{{GREETING}}</p><a href="https://beforethebell.in/secondaries?utm_source=emailer&utm_medium=email&utm_campaign=desk-jan-2027">x</a>';
  const a = personalise(html, "desk-jan-2027", "A@x.com", "Hi A & B,"), b = personalise(html, "desk-jan-2027", "b@x.com", "");
  assert.ok(a.includes("Hi A &amp; B,") && b.includes("Hello,"));
  assert.ok(a.includes(`utm_campaign=desk-jan-2027&utm_content=${linkCode("desk-jan-2027", "a@x.com")}`));
  assert.notEqual(linkCode("desk-jan-2027", "a@x.com"), linkCode("desk-jan-2027", "b@x.com"));
  assert.match(linkCode("desk-jan-2027", "a@x.com"), /^r[0-9a-f]{9}$/);
});

test("the emailer refuses a bad request and never mails a barred address", async () => {
  assert.ok("error" in await sendEmailer({ campaign: "Bad Name", subject: "s", html: "x".repeat(300) + "{{GREETING}}", recipients: [] }));
  assert.ok("error" in await sendEmailer({ campaign: "ok-name", subject: "s", html: "short", recipients: [] }));
  const out = await sendEmailer({ campaign: "test-guard", subject: "s", html: "x".repeat(300) + "{{GREETING}}", recipients: [{ email: "chandrakant.soni@example.com" }, { email: "someone@alteria.vc" }, { email: "not-an-email" }] });
  assert.ok("ok" in out && out.sent === 0 && out.refused.length === 3);
});

test("an emailer goes once to each address, with its own greeting and code, and shows up in the results", async () => {
  const http = await import("node:http");
  const got: { to: string; subject: string; html: string; from: string; reply_to: string }[] = [];
  const srv = http.createServer((req, res) => {
    let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => { got.push(JSON.parse(body)); res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ id: `re_${got.length}` })); });
  });
  await new Promise<void>((r) => srv.listen(0, r));
  const port = (srv.address() as { port: number }).port;
  process.env.RESEND_API_KEY = "test"; process.env.RESEND_API_URL = `http://127.0.0.1:${port}`;
  try {
    const campaign = `t-${Date.now()}`;
    const html = `<p>{{GREETING}}</p><a href="https://beforethebell.in/secondaries?utm_source=emailer&utm_medium=email&utm_campaign=${campaign}">See</a>` + "<p>pad</p>".repeat(40);
    const list = [{ email: "One@Example.test", greeting: "Hi One," }, { email: "two@example.test", greeting: "" }];
    const a = await sendEmailer({ campaign, subject: "Blocks", html, recipients: list });
    assert.ok("ok" in a && a.sent === 2 && a.total === 2, JSON.stringify(a));
    assert.deepEqual(got.map((g) => g.to), ["one@example.test", "two@example.test"]);
    assert.ok(got[0].html.includes("Hi One,") && got[1].html.includes("Hello,"));
    assert.ok(got[0].html.includes(`utm_content=${linkCode(campaign, "one@example.test")}`) && !got[0].html.includes("{{GREETING}}"));
    assert.match(got[0].from, /desk@beforethebell\.in/);
    const b = await sendEmailer({ campaign, subject: "Blocks", html, recipients: [...list, { email: "three@example.test" }] });
    assert.ok("ok" in b && b.sent === 1 && b.skipped === 2 && b.total === 3);
    const { emailerStats } = await import("../lib/emailer");
    const { getDb } = await import("../lib/db");
    const { events } = await import("../db/schema");
    const db = await getDb();
    await db.insert(events).values([{ kind: "campaign_visit", meta: { c: campaign, t: linkCode(campaign, "one@example.test"), p: "/secondaries", first: true } },
      { kind: "campaign_visit", meta: { c: campaign, t: linkCode(campaign, "one@example.test"), p: "/secondaries/giva-unlisted-shares", first: false } },
      { kind: "campaign_visit", meta: { c: campaign, t: "", p: "/", first: true } }]);
    const st = await emailerStats(campaign);
    assert.equal(st.sent, 3); assert.equal(st.pageViews, 3); assert.equal(st.visitors, 1); assert.equal(st.landings, 2); assert.equal(st.forwarded, 1);
    const one = st.people.find((p) => p.to === "one@example.test")!;
    assert.equal(one.visits, 2); assert.deepEqual(one.pages.sort(), ["/secondaries", "/secondaries/giva-unlisted-shares"]);
    // States read from the mail service's dashboard are recorded, and a later state is never moved back.
    const { markEmailer } = await import("../lib/emailer");
    const m = await markEmailer(campaign, [{ email: "One@example.test", event: "clicked" }, { email: "two@example.test", event: "opened" }, { email: "three@example.test", event: "suppressed" }, { email: "nobody@example.test", event: "opened" }, { email: "two@example.test", event: "nonsense" }]);
    assert.equal(m.set, 3); assert.deepEqual(m.unknown, ["nobody@example.test", "two@example.test"]);
    assert.equal((await markEmailer(campaign, [{ email: "one@example.test", event: "delivered" }])).set, 0);
    const st2 = await emailerStats(campaign);
    assert.deepEqual([st2.delivered, st2.opened, st2.clicked, st2.bounced], [2, 2, 1, 1]);
  } finally { delete process.env.RESEND_API_KEY; delete process.env.RESEND_API_URL; srv.close(); }
});

test("the desk is alerted once when an emailed office visits, and not for a forwarded link", async () => {
  const { alertEmailerVisit, pageInWords } = await import("../lib/emailer");
  const { getDb } = await import("../lib/db");
  const { emailLog, events, notifications } = await import("../db/schema");
  const { eq, and, like } = await import("drizzle-orm");
  const db = await getDb();
  const campaign = `a-${Date.now()}`, to = "visitor@example.test", code = linkCode(campaign, to);
  await db.insert(emailLog).values({ resendId: "re_alert", kind: "emailer", step: campaign, to, subject: "Blocks" });
  const alerts = async () => (await db.select().from(notifications).where(and(eq(notifications.toAdmin, true), like(notifications.body, `%${to}%`)))).length;
  await db.insert(events).values({ kind: "campaign_visit", meta: { c: campaign, t: code, p: "/secondaries/giva-unlisted-shares", first: true } });
  assert.equal(await alertEmailerVisit(campaign, code, "/secondaries/giva-unlisted-shares"), true);
  assert.equal(await alerts(), 1);
  await db.insert(events).values({ kind: "campaign_visit", meta: { c: campaign, t: code, p: "/secondaries", first: false } });
  assert.equal(await alertEmailerVisit(campaign, code, "/secondaries"), false, "a second page in the same half hour is not a second alert");
  assert.equal(await alertEmailerVisit(campaign, "rnotmailed", "/secondaries"), false);
  assert.equal(await alertEmailerVisit(campaign, "", "/"), false);
  assert.equal(await alerts(), 1);
  assert.equal(pageInWords("/secondaries/giva-unlisted-shares"), "Giva (unlisted shares)");
  assert.equal(pageInWords("/secondaries"), "the Unlisted shares list");
});
