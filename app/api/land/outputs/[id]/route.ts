import { owner, fileResponse } from "../../_guard";
import { readOutput } from "@/lib/land/server/outputs/build";

const TYPE: Record<string, string> = { pdf: "application/pdf", kml: "application/vnd.google-earth.kml+xml", zip: "application/zip" };

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return owner(async (me) => {
    const { output, data } = await readOutput(me, id);
    return fileResponse(data, output.filename, TYPE[output.filename.split(".").pop() ?? ""] ?? "application/octet-stream");
  });
}
