import { type NextRequest } from "next/server";
import { requirePerm, log } from "@/lib/auth";
import { packPdf } from "@/lib/pack";

// Desk only: the investor pack PDF for one deal (built from the latest "Investor pack" run on the deal page).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await requirePerm("workflow");
  const id = Number((await params).id);
  const pdf = await packPdf(id);
  if (!pdf) return new Response("No investor pack yet: build it on the deal page first.", { status: 404 });
  await log(me, `Downloaded the investor pack for ${pdf.company}`, id, { entity: "deal", entityId: id });
  const name = `${pdf.company.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "")}-investor-pack.pdf`;
  return new Response(Buffer.from(pdf.bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${name}"`, "cache-control": "private, no-store" } });
}
