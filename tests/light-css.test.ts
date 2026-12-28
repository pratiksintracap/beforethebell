import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// app/light.css is written from app/light.src.css by scripts/light-css.mjs. If someone edits one and not the other, fail.
test("light.css matches what light.src.css generates", async () => {
  const { build } = await import("../scripts/light-css.mjs" as string);
  const dir = new URL("../app/", import.meta.url);
  assert.equal(readFileSync(new URL("light.css", dir), "utf8"), build(readFileSync(new URL("light.src.css", dir), "utf8")), "run: node scripts/light-css.mjs");
});

test("every light rule is scoped to light mode, so dark mode cannot change", () => {
  const css = readFileSync(new URL("../app/light.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const sels = [...css.matchAll(/(?:^|[{}])\s*([^{}@]+)\{[^{}]*\}/g)].flatMap((m) => m[1].split(","));
  assert.ok(sels.length > 100);
  for (const s of sels) assert.match(s.trim(), /^:root(\[data-theme=light\]|:not\(\[data-theme=dark\]\)) /, s);
});
