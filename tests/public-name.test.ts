import test from "node:test";
import assert from "node:assert/strict";
import { nameMayOpen, parseIds, publicTitle } from "../lib/public-name";

test("a visitor sees a company's name only when the desk has opened it", () => {
  const d = { company: "Acme Ltd", title: "Steel maker" };
  assert.equal(publicTitle(d), "Steel maker");
  assert.equal(publicTitle({ ...d, nameOpen: true }), "Acme Ltd");
});
test("only a pure secondary may open its name", () => {
  assert.ok(nameMayOpen({ category: "Pre-IPO secondary" }));
  for (const x of [{ category: "Pre-IPO primary" }, { category: "Growth round" }, { category: "Pre-IPO secondary", issue: "mixed" }, { category: "Pre-IPO secondary", issue: "primary" }]) assert.ok(!nameMayOpen(x), JSON.stringify(x));
});
test("a broken setting hides every name", () => { for (const v of [undefined, "", "{}", "x", '["1"]']) assert.deepEqual(parseIds(v), []); });
