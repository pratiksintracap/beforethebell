import { ImageResponse } from "next/og";
import { listSecondaries } from "@/lib/secondaries";

// The card WhatsApp, LinkedIn and Google show when a company's unlisted-share page is shared: the name and the
// indicative price the desk shows on the page. Nothing about the seller.
// A plain route: inside a route group Next adds a suffix to the file convention's address, and the shared link then 404s.
const size = { width: 1200, height: 630 };

export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug;
  const x = (await listSecondaries()).find((y) => y.slug === slug);
  const name = x?.name ?? "Unlisted shares";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "linear-gradient(155deg, #1a2848 0%, #0b1730 55%, #070e1f 100%)", color: "#e8edf7", padding: "60px 72px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div style={{ width: 52, height: 52, borderRadius: 12, background: "#122247", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg viewBox="0 0 26 26" width="32" height="32"><path d="M5.6 18.2V12.4a6.4 6.4 0 0 1 12.8 0v5.8l1.9 2.1H3.7z" fill="none" stroke="#ffffff" strokeWidth="2.4" strokeLinejoin="round" /><circle cx="12" cy="23.2" r="1.7" fill="#ffffff" /><circle cx="21" cy="5" r="3" fill="#2ed39a" /></svg>
          </div>
          <div style={{ fontSize: 32, fontWeight: 700, color: "#ffffff" }}>Before the Bell</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ fontSize: name.length > 22 ? 74 : 92, fontWeight: 700, color: "#ffffff", lineHeight: 1.05, maxWidth: 1050 }}>{name}</div>
          <div style={{ fontSize: 40, color: "#c9d3ea" }}>unlisted shares</div>
          {x?.val
            ? <div style={{ display: "flex", alignItems: "flex-end", gap: 20, marginTop: 18 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  {/* The rupee sign is drawn, since the image font may not carry it. */}
                  <svg viewBox="0 0 24 34" width="46" height="66"><path d="M3 4h18M3 11.5h18M3 4h6.5a7.5 7.5 0 0 1 0 15H3l13 12" fill="none" stroke="#f5b72e" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  <div style={{ fontSize: 86, fontWeight: 700, color: "#f5b72e", lineHeight: 1 }}>{`${x.val} Cr`}</div>
                </div>
                <div style={{ fontSize: 32, color: "#c9d3ea", marginBottom: 10 }}>{`valuation, indicative${x.asOf ? `, ${x.asOf}` : ""}`}</div>
              </div>
            : <div style={{ fontSize: 48, fontWeight: 700, color: "#f5b72e", marginTop: 18 }}>Valuation on request</div>}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 26, color: "#a9b5d1" }}>
          <span>beforethebell.in/secondaries</span><span>Enquire to buy or sell</span>
        </div>
      </div>
    ),
    size,
  );
}
