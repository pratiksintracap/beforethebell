import { owner, fileResponse } from "../../_guard";
import { readDocument } from "@/lib/land/server/documents";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return owner(async (me) => {
    const { doc, data } = await readDocument(me, id);
    return fileResponse(data, doc.filename, doc.contentType);
  });
}
