import { test } from "node:test";
import assert from "node:assert/strict";

// lib/secondaries.ts imports the database; test the two pure helpers through a stub of "server-only".
const load = async () => await import("../lib/secondaries");

test("a secondary name's page address is built from its name", async () => {
  const { slugOf } = await load();
  assert.equal(slugOf("ACME"), "acme-unlisted-shares");
  assert.equal(slugOf("Acme Foods"), "acme-foods-unlisted-shares");
  assert.equal(slugOf("  The Sleep Co. (India) "), "the-sleep-co-india-unlisted-shares");
  assert.equal(slugOf("—"), "company-unlisted-shares");
});

test("indicative terms are read safely and trimmed", async () => {
  const { parseTerms } = await load();
  assert.deepEqual(parseTerms(""), {});
  assert.deepEqual(parseTerms("not json"), {});
  assert.deepEqual(parseTerms('{"ring":{"price":" 1,250 ","val":" 6,600 ","lot":"100 shares","asOf":"28 Dec 2026","seller":"X"}}'), { ring: { price: "1,250", val: "6,600", lot: "100 shares", asOf: "28 Dec 2026" } });
  assert.deepEqual(parseTerms('{"ring":"x","pet":null}'), {});
});

test("company facts are trimmed, and a name with nothing to say is dropped", async () => {
  const { parseFacts } = await load();
  const got = parseFacts(JSON.stringify({ a: { about: "  Makes things.  ", rows: [["Founded", "2019"], ["", "x"], ["Too", "many", "cells"], "bad"], listing: "None reported.", asOf: "28 Dec 2026", sources: "News" }, b: { about: "", rows: [] }, c: null }));
  assert.deepEqual(got, { a: { about: "Makes things.", rows: [["Founded", "2019"]], listing: "None reported.", asOf: "28 Dec 2026", sources: "News" } });
  assert.deepEqual(parseFacts("not json"), {});
  assert.equal(parseFacts(JSON.stringify({ a: { about: "x".repeat(900) } })).a.about.length, 420);
});

test("a deal-run sale on the board shows its valuation only to an approved visitor", async () => {
  const { crOf, boardHtml } = await load();
  assert.equal(crOf("₹1,200 Cr"), "1,200");
  assert.equal(crOf("1,200 crore pre-money"), "1,200");
  assert.equal(crOf("on request"), "");
  const row = { slug: "x", name: "Sample Co", sub: "Defence", gated: true };
  assert.match(boardHtml([], [{ ...row, val: "1,200" }], "yes"), /₹1,200 Cr<\/b><small>valuation/);
  const out = boardHtml([], [row], "no");
  assert.match(out, /Sign in/);
  assert.doesNotMatch(out, /1,200/);
});
