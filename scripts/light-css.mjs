// Writes app/light.css from app/light.src.css. Every rule in the source is repeated for the two ways a
// visitor can be in light mode: the theme button (data-theme=light) and the device's own setting.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function build(src) {
  const css = src.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = []; // { media: string | null, sel: string, body: string }
  const re = /@media\s*([^{]+)\{((?:[^{}]*\{[^{}]*\})*)\s*\}|([^{}@]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    if (m[1] !== undefined) for (const r of m[2].matchAll(/([^{}]+)\{([^{}]*)\}/g)) rules.push({ media: m[1].trim(), sel: r[1].trim(), body: r[2].trim() });
    else rules.push({ media: null, sel: m[3].trim(), body: m[4].trim() });
  }
  const pre = (p, sel) => sel.split(",").map((s) => `${p} ${s.trim()}`).join(",");
  const out = ["/* Written by scripts/light-css.mjs from light.src.css. Do not edit by hand. */"];
  for (const r of rules) {
    const byButton = `${pre(":root[data-theme=light]", r.sel)}{${r.body}}`;
    const byDevice = `${pre(":root:not([data-theme=dark])", r.sel)}{${r.body}}`;
    out.push(r.media ? `@media ${r.media}{${byButton}}` : byButton);
    out.push(`@media (prefers-color-scheme:light)${r.media ? ` and ${r.media}` : ""}{${byDevice}}`);
  }
  return out.join("\n") + "\n";
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = new URL("../app/", import.meta.url);
  writeFileSync(new URL("light.css", dir), build(readFileSync(new URL("light.src.css", dir), "utf8")));
  console.log("app/light.css written");
}
