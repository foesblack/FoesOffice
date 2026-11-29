import { handle, readJson, str } from "@/lib/http";
import { sendMessage } from "@/lib/orchestrator";

type Ctx = { params: Promise<{ taskId: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const { taskId } = await params;
  return handle(async () => {
    const b = await readJson(req);
    return { runId: sendMessage(taskId, str(b.message)) };
  }, 201);
}
