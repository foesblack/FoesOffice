import { listAgentMessages } from "@/lib/agentMessages";
import { handle } from "@/lib/http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ taskId: string }> };

/** Percakapan Leader ↔ agen untuk satu tugas. `after` = id terakhir yang sudah dimiliki klien. */
export async function GET(req: Request, { params }: Ctx) {
  const { taskId } = await params;
  const after = Number(new URL(req.url).searchParams.get("after") ?? 0) || 0;
  return handle(() => listAgentMessages(taskId, after));
}
