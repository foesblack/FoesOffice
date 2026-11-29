import { handle, readJson, str } from "@/lib/http";
import { startTask } from "@/lib/orchestrator";
import { listTasks } from "@/lib/repo";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(() => listTasks(id));
}

/** Membuat tugas baru dengan pesan pertama untuk Leader. */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(async () => {
    const b = await readJson(req);
    return startTask(id, str(b.message));
  }, 201);
}
