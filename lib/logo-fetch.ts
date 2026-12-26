// Reads one logo file from a public website, for the desk. Only https, a normal host name, an image, and a small file.
const TYPES = ["image/png", "image/webp", "image/jpeg", "image/svg+xml"];
const MAX = 300_000;

export function logoUrlOk(url: string) {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  return u.protocol === "https:" && !u.port && !u.username && !u.password && /^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname) && !/\.(local|internal|localhost|test)$/i.test(u.hostname);
}
/** A picture only: nothing in the file may run or load anything. */
export const svgOk = (t: string) => /<svg[\s>]/i.test(t) && !/<script|<foreignObject|\son\w+\s*=|javascript:|<!ENTITY|(href|src)\s*=\s*["']\s*(https?:)?\/\//i.test(t);

/** Some file servers do not name the type: read it from the first bytes. */
export function sniff(b: Buffer): string | null {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

export async function fetchLogo(url: string): Promise<{ mime: string; data: string; bytes: number } | { error: string }> {
  if (!logoUrlOk(url)) return { error: "Give an https address on a public website." };
  try {
    // Redirects are refused: the address has to be the file itself.
    const r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(10_000), headers: { accept: "image/*" }, cache: "no-store" });
    let mime = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const unlabelled = mime === "application/octet-stream" || mime === "binary/octet-stream";
    if (!r.ok || !(TYPES.includes(mime) || unlabelled)) return { error: `That address gave ${r.status} ${mime || "no type"}, not a picture.` };
    if (Number(r.headers.get("content-length") || 0) > MAX) return { error: "That file is over 300 KB." };
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX) return { error: "That file is over 300 KB." };
    if (unlabelled) mime = sniff(buf) ?? "";
    if (!mime) return { error: "That file is not a picture." };
    if (mime === "image/svg+xml" && !svgOk(buf.toString("utf8"))) return { error: "That SVG holds more than a drawing." };
    return { mime, data: buf.toString("base64"), bytes: buf.length };
  } catch { return { error: "That address could not be read." }; }
}
