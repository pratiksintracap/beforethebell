import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { Area } from "@/lib/land/geo";
import { FIRM } from "@/lib/land/brand";

/*
 * A small block-based PDF writer for buyer outputs. Content is described as blocks (heading, paragraph, key-value
 * table, table, parcel drawing); the same blocks are flattened to plain text for the leak guard before rendering,
 * so the guard scans exactly what the buyer will read.
 */

export type Block =
  | { t: "title"; text: string; sub?: string }
  | { t: "h"; text: string }
  | { t: "p"; text: string; muted?: boolean }
  | { t: "kv"; rows: [string, string][] }
  | { t: "table"; head: string[]; rows: string[][]; widths?: number[] }
  | { t: "bullets"; items: string[] }
  | { t: "drawing"; shapes: { label: string; geom: Area; tone: "secured" | "talks" | "open" | "out" }[]; height?: number; caption?: string }
  | { t: "space"; h?: number }
  | { t: "pagebreak" };

export function blocksToText(blocks: Block[], extra: string[] = []): string {
  const out: string[] = [...extra];
  for (const b of blocks) {
    if (b.t === "title") out.push(b.text, b.sub ?? "");
    else if (b.t === "h" || b.t === "p") out.push(b.text);
    else if (b.t === "kv") for (const [k, v] of b.rows) out.push(`${k}: ${v}`);
    else if (b.t === "table") out.push(b.head.join(" | "), ...b.rows.map((r) => r.join(" | ")));
    else if (b.t === "bullets") out.push(...b.items);
    else if (b.t === "drawing") out.push(b.caption ?? "", ...b.shapes.map((s) => s.label));
  }
  return out.join("\n");
}

const A4 = { w: 595.28, h: 841.89 };
const M = { x: 48, top: 56, bottom: 60 };
const INK = rgb(0.106, 0.169, 0.42);
const TEXT = rgb(0.11, 0.13, 0.19);
const MUTED = rgb(0.36, 0.39, 0.45);
const RULE = rgb(0.86, 0.86, 0.84);
const TONE = {
  secured: { fill: rgb(0.12, 0.48, 0.3), stroke: rgb(0.08, 0.35, 0.2) },
  talks: { fill: rgb(0.86, 0.6, 0.12), stroke: rgb(0.6, 0.4, 0.05) },
  open: { fill: rgb(0.55, 0.6, 0.7), stroke: rgb(0.35, 0.39, 0.47) },
  out: { fill: rgb(0.85, 0.3, 0.25), stroke: rgb(0.6, 0.15, 0.12) },
};

type Fonts = { r: PDFFont; m: PDFFont; b: PDFFont };

function font(name: string) {
  return readFileSync(join(process.cwd(), "lib", "land", "fonts", name));
}

export async function renderPdf(opts: { blocks: Block[]; confidentiality: string; docTitle: string }): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(opts.docTitle);
  pdf.setAuthor(FIRM.name);
  pdf.setCreator(FIRM.name);
  pdf.setProducer(FIRM.name);
  const f: Fonts = {
    r: await pdf.embedFont(font("noto-sans-latin-400-normal.woff"), { subset: true }),
    m: await pdf.embedFont(font("noto-sans-latin-600-normal.woff"), { subset: true }),
    b: await pdf.embedFont(font("noto-sans-latin-700-normal.woff"), { subset: true }),
  };
  const W = A4.w - M.x * 2;
  let page!: PDFPage;
  let y = 0;
  const pages: PDFPage[] = [];
  const newPage = () => {
    page = pdf.addPage([A4.w, A4.h]);
    pages.push(page);
    y = A4.h - M.top;
    page.drawText(FIRM.short.toUpperCase(), { x: M.x, y: A4.h - 32, size: 8.5, font: f.b, color: INK });
    page.drawText(opts.confidentiality, { x: A4.w - M.x - f.r.widthOfTextAtSize(opts.confidentiality, 7.5), y: A4.h - 32, size: 7.5, font: f.r, color: MUTED });
    page.drawLine({ start: { x: M.x, y: A4.h - 38 }, end: { x: A4.w - M.x, y: A4.h - 38 }, thickness: 0.5, color: RULE });
  };
  const need = (h: number) => {
    if (y - h < M.bottom) newPage();
  };
  const wrap = (text: string, fnt: PDFFont, size: number, width: number): string[] => {
    const lines: string[] = [];
    for (const para of text.split("\n")) {
      let line = "";
      for (const word of para.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (fnt.widthOfTextAtSize(next, size) > width && line) {
          lines.push(line);
          line = word;
        } else line = next;
      }
      lines.push(line);
    }
    return lines;
  };
  const write = (text: string, fnt: PDFFont, size: number, color = TEXT, x = M.x, width = W, lh = size * 1.45) => {
    for (const l of wrap(text, fnt, size, width)) {
      need(lh);
      page.drawText(l, { x, y: y - size, size, font: fnt, color });
      y -= lh;
    }
  };

  newPage();
  for (const b of opts.blocks) {
    switch (b.t) {
      case "title":
        need(70);
        write(b.text, f.b, 20, INK);
        if (b.sub) write(b.sub, f.r, 10.5, MUTED);
        y -= 10;
        break;
      case "h":
        need(90); // keep a heading with the first lines under it
        y -= 10;
        write(b.text, f.b, 12, INK);
        page.drawLine({ start: { x: M.x, y: y + 3 }, end: { x: A4.w - M.x, y: y + 3 }, thickness: 0.5, color: RULE });
        y -= 6;
        break;
      case "p":
        write(b.text, f.r, 9.5, b.muted ? MUTED : TEXT);
        y -= 4;
        break;
      case "bullets":
        for (const it of b.items) {
          need(14);
          page.drawText("•", { x: M.x + 2, y: y - 9.5, size: 9.5, font: f.r, color: INK });
          write(it, f.r, 9.5, TEXT, M.x + 14, W - 14);
        }
        y -= 4;
        break;
      case "kv": {
        const kw = 150;
        for (const [k, v] of b.rows) {
          const lines = wrap(v || "—", f.r, 9.5, W - kw);
          const h = lines.length * 13.5 + 4;
          need(h);
          page.drawText(k, { x: M.x, y: y - 9.5, size: 9, font: f.m, color: MUTED });
          lines.forEach((l, i) => page.drawText(l, { x: M.x + kw, y: y - 9.5 - i * 13.5, size: 9.5, font: f.r, color: TEXT }));
          y -= h;
          page.drawLine({ start: { x: M.x, y: y + 2 }, end: { x: A4.w - M.x, y: y + 2 }, thickness: 0.3, color: RULE });
        }
        y -= 6;
        break;
      }
      case "table": {
        const n = b.head.length;
        const widths = b.widths ?? Array(n).fill(1);
        const tot = widths.reduce((s, x) => s + x, 0);
        const cols = widths.map((x) => (x / tot) * W);
        const drawRow = (cells: string[], fnt: PDFFont, color = TEXT) => {
          const wrapped = cells.map((c, i) => wrap(c || "—", fnt, 8.5, cols[i] - 6));
          const h = Math.max(...wrapped.map((w) => w.length)) * 12 + 5;
          need(h);
          let x = M.x;
          wrapped.forEach((ls, i) => {
            ls.forEach((l, j) => page.drawText(l, { x: x + 2, y: y - 9 - j * 12, size: 8.5, font: fnt, color }));
            x += cols[i];
          });
          y -= h;
          page.drawLine({ start: { x: M.x, y: y + 2 }, end: { x: A4.w - M.x, y: y + 2 }, thickness: 0.3, color: RULE });
        };
        drawRow(b.head, f.m, MUTED);
        for (const r of b.rows) drawRow(r, f.r);
        y -= 8;
        break;
      }
      case "drawing": {
        const h = b.height ?? 300;
        need(h + 30);
        drawShapes(page, f, b.shapes, { x: M.x, y: y - h, w: W, h });
        y -= h + 8;
        if (b.caption) write(b.caption, f.r, 8, MUTED);
        y -= 4;
        break;
      }
      case "space":
        y -= b.h ?? 10;
        break;
      case "pagebreak":
        newPage();
        break;
    }
  }
  const footer = `${FIRM.name} · ${FIRM.website.replace("https://", "")} · ${FIRM.email}`;
  pages.forEach((p, i) => {
    p.drawText(footer, { x: M.x, y: 28, size: 7.5, font: f.r, color: MUTED });
    const n = `${i + 1} / ${pages.length}`;
    p.drawText(n, { x: A4.w - M.x - f.r.widthOfTextAtSize(n, 7.5), y: 28, size: 7.5, font: f.r, color: MUTED });
  });
  return Buffer.from(await pdf.save());
}

/** Draws parcel outlines to scale, north up, with a scale bar. Coordinates are projected locally (equirectangular). */
function drawShapes(page: PDFPage, f: Fonts, shapes: { label: string; geom: Area; tone: keyof typeof TONE }[], box: { x: number; y: number; w: number; h: number }) {
  page.drawRectangle({ x: box.x, y: box.y, width: box.w, height: box.h, borderColor: RULE, borderWidth: 0.6, color: rgb(0.98, 0.98, 0.97) });
  const rings = shapes.flatMap((s) => (s.geom.type === "Polygon" ? [s.geom.coordinates] : s.geom.coordinates));
  const pts = rings.flatMap((r) => r[0]);
  if (!pts.length) {
    page.drawText("Boundaries not yet mapped", { x: box.x + 12, y: box.y + box.h / 2, size: 9, font: f.r, color: MUTED });
    return;
  }
  const lat0 = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 110_540;
  const xs = pts.map((p) => p[0] * kx);
  const ys = pts.map((p) => p[1] * ky);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = 28;
  const s = Math.min((box.w - pad * 2) / Math.max(maxX - minX, 1), (box.h - pad * 2) / Math.max(maxY - minY, 1));
  const ox = box.x + pad + ((box.w - pad * 2) - (maxX - minX) * s) / 2;
  const oy = box.y + pad + ((box.h - pad * 2) - (maxY - minY) * s) / 2;
  const P = (p: number[]) => ({ x: ox + (p[0] * kx - minX) * s, y: oy + (p[1] * ky - minY) * s });
  for (const sh of shapes) {
    const polys = sh.geom.type === "Polygon" ? [sh.geom.coordinates] : sh.geom.coordinates;
    const tone = TONE[sh.tone];
    let cx = 0, cy = 0, n = 0;
    for (const poly of polys) {
      const outer = poly[0].map(P);
      // pdf-lib draws SVG paths in a top-down space: flip y relative to the page.
      const d = outer.map((q, i) => `${i ? "L" : "M"}${q.x.toFixed(2)} ${(-q.y).toFixed(2)}`).join(" ") + " Z";
      page.drawSvgPath(d, { x: 0, y: 0, color: tone.fill, opacity: 0.28, borderColor: tone.stroke, borderWidth: 1.1 });
      for (const q of outer) { cx += q.x; cy += q.y; n++; }
    }
    if (n && sh.label) {
      const lw = f.m.widthOfTextAtSize(sh.label, 7.5);
      page.drawText(sh.label, { x: cx / n - lw / 2, y: cy / n - 3, size: 7.5, font: f.m, color: rgb(0.1, 0.1, 0.15) });
    }
  }
  // Scale bar: a round number of metres near a fifth of the box width.
  const target = (box.w / 5) / s;
  const step = [10, 20, 50, 100, 200, 250, 500, 1000, 2000, 5000].find((v) => v >= target) ?? 5000;
  const len = step * s;
  const bx = box.x + 12, by = box.y + 12;
  page.drawLine({ start: { x: bx, y: by }, end: { x: bx + len, y: by }, thickness: 1.5, color: TEXT });
  page.drawText(step >= 1000 ? `${step / 1000} km` : `${step} m`, { x: bx, y: by + 4, size: 7, font: f.r, color: TEXT });
  // North arrow
  const nx = box.x + box.w - 18, ny = box.y + box.h - 30;
  page.drawSvgPath(`M${nx} ${-(ny + 14)} L${nx - 5} ${-ny} L${nx + 5} ${-ny} Z`, { x: 0, y: 0, color: TEXT });
  page.drawText("N", { x: nx - 3, y: ny + 16, size: 8, font: f.b, color: TEXT });
}
