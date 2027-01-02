import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTerm, rollUp } from "../lib/search-miss";

test("a searched name is kept as a plain company name, or not at all", () => {
  assert.equal(cleanTerm("  Zepto  "), "Zepto");
  assert.equal(cleanTerm("boAt   Lifestyle"), "boAt Lifestyle");
  assert.equal(cleanTerm("M&M's <script>"), "M&M's script");
  assert.equal(cleanTerm("ab"), "");
  assert.equal(cleanTerm("12345"), "");
  assert.equal(cleanTerm("x".repeat(90)).length, 60);
  assert.equal(cleanTerm(null), "");
});

test("the desk sees one row per name, most searched first, with half-typed names folded in", () => {
  const d = (n: number) => new Date(Date.UTC(2027, 0, n));
  const rows = rollUp([
    { q: "zep", at: d(1) }, { q: "Zepto", at: d(2), officeId: 7 }, { q: "zepto", at: d(3), officeId: 7 }, { q: "zepto", at: d(4), officeId: 9 },
    { q: "PhonePe", at: d(5) }, { q: "??", at: d(6) },
  ]);
  assert.deepEqual(rows.map((r) => [r.q, r.times, r.offices]), [["Zepto", 4, 2], ["PhonePe", 1, 0]]);
  assert.equal(+rows[0].last, +d(4));
});
