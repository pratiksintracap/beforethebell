import { owner, fileResponse } from "../../../_guard";
import { getDeal } from "@/lib/land/server/deals";
import { isArea, toKml, type Area } from "@/lib/land/geo";

/** Internal KML with every boundary named by survey number (not a buyer output: no leak check). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return owner(async (me) => {
    const v = await getDeal(me, id);
    const places = v.parcels.filter((p) => isArea(p.polygon)).map((p) => ({ name: p.surveyNo, description: p.aggStatus.replace(/_/g, " "), geom: p.polygon as Area }));
    return fileResponse(Buffer.from(toKml(v.deal.name, places), "utf8"), `${v.deal.name.replace(/[^\w -]+/g, "")} - internal.kml`, "application/vnd.google-earth.kml+xml");
  });
}
