import test from "node:test";
import assert from "node:assert/strict";
import { logoUrlOk, svgOk } from "../lib/logo-fetch";

test("a logo comes only from an https address on a public website", () => {
  assert.ok(logoUrlOk("https://brand.example.com/logo.png?v=2"));
  for (const u of ["http://brand.example.com/a.png", "https://127.0.0.1/a.png", "https://localhost/a.png", "https://[::1]/a.png", "https://db.internal/a.png", "https://a.example.com:8443/x.png", "https://u:p@a.example.com/x.png", "file:///etc/passwd", "x"]) assert.ok(!logoUrlOk(u), u);
});
test("an SVG logo may only draw", () => {
  assert.ok(svgOk('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1"/></svg>'));
  for (const t of ["<svg><script>1</script></svg>", '<svg onload="x()"></svg>', "<svg><foreignObject/></svg>", '<svg><image href="https://x.example/a.png"/></svg>', "<p>no</p>"]) assert.ok(!svgOk(t), t);
});
