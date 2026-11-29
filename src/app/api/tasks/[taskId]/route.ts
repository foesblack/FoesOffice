import { handle } from "@/lib/http";
import { getTaskDetail } from "@/lib/repo";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ taskId: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { taskId } = await params;
  return handle(() => getTaskDetail(taskId));
}
