import test from "node:test";
import assert from "node:assert/strict";
import { firstLine, shortTitle, weeklyBody } from "../lib/digest-mail";

test("headlines are cut at the colon only when the first part stands alone", () => {
  assert.equal(shortTitle("SEBI approves the SME IPO rewrite: a six-month lock-in"), "SEBI approves the SME IPO rewrite");
  assert.equal(shortTitle("Your shares must become equity before the IPO. What conversion does"), "Your shares must become equity before the IPO");
  assert.equal(shortTitle("2026: the year in IPOs"), "2026: the year in IPOs");
});
test("one sentence of the summary", () => {
  assert.equal(firstLine("The median stock was up 5.5% on its price. More follows."), "The median stock was up 5.5% on its price.");
  assert.equal(firstLine(null), "");
});
test("one lead and at most two more, with the text escaped", () => {
  const p = (n: number) => ({ slug: `a${n}`, title: `Headline <${n}>`, dek: null, externalUrl: null });
  const h = weeklyBody([p(1), p(2), p(3), p(4)], { label: "Go", href: "https://x.example" });
  assert.ok(h.includes("Headline &lt;3&gt;") && !h.includes("a4") && !h.includes("<1>"));
});
