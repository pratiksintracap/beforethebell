/* Before the Bell app: keeps the site's static files on the phone for speed and shows an offline page.
   Pages are never stored on the device: every page still comes fresh from the server. */
const V = "btb-v4";
const STATIC = ["/offline", "/icon-192.png", "/icon-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(STATIC)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const ks = await caches.keys();
    await Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)));
    // Ask for the next page while this worker is still waking up, so a tap never waits for it.
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => {});
    await self.clients.claim();
  })());
});
const keep = (r, res) => { if (res && res.ok && res.type === "basic") { const cp = res.clone(); caches.open(V).then((c) => c.put(r, cp)).catch(() => {}); } return res; };
self.addEventListener("fetch", (e) => {
  const r = e.request; if (r.method !== "GET") return;
  const u = new URL(r.url); if (u.origin !== location.origin) return;
  if (r.mode === "navigate") {
    e.respondWith((async () => {
      try { return (await e.preloadResponse) || (await fetch(r)); } catch (x) { return (await caches.match("/offline")) || Response.error(); }
    })());
    return;
  }
  if (r.headers.has("range")) return; // the film is streamed in parts: leave it to the browser
  const p = u.pathname;
  // Files whose address changes whenever they change: the copy on the phone is always right.
  if (p.startsWith("/_next/static/") || p.startsWith("/fonts/") || (p.startsWith("/js/") && u.search)) {
    e.respondWith(caches.match(r).then((hit) => hit || fetch(r).then((res) => keep(r, res))));
    return;
  }
  // Pictures and icons: show the copy on the phone at once and fetch a fresh one for next time.
  if (/\.(png|jpe?g|webp|svg|ico|woff2)$/.test(p) && !p.startsWith("/api/")) {
    e.respondWith(caches.match(r).then((hit) => {
      const fresh = fetch(r).then((res) => keep(r, res));
      if (hit) { e.waitUntil(fresh.catch(() => {})); return hit; }
      return fresh;
    }));
  }
});
