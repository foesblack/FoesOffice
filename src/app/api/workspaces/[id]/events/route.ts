import { listEvents, lastEventId } from "@/lib/events";
import { handle } from "@/lib/http";
import { getWorkspace } from "@/lib/repo";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** Kejadian tugas setelah id tertentu. Dipakai Kantor Virtual untuk memicu animasi. */
export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  const after = Number(new URL(req.url).searchParams.get("after") ?? 0) || 0;
  return handle(() => {
    getWorkspace(id);
    return { events: listEvents(id, after), lastEventId: lastEventId(id) };
  });
}
