import { handle, readJson, str } from "@/lib/http";
import { retryRun } from "@/lib/orchestrator";
import { HttpError } from "@/lib/repo";

type Ctx = { params: Promise<{ taskId: string }> };

/** Coba ulang eksekusi yang gagal, mulai dari tahap yang dipilih. */
export async function POST(req: Request, { params }: Ctx) {
  const { taskId } = await params;
  return handle(async () => {
    const b = await readJson(req);
    const runId = str(b.runId);
    if (!runId) throw new HttpError(400, "runId wajib diisi.");
    const from = b.fromPosition === undefined || b.fromPosition === null ? undefined : Number(b.fromPosition);
    retryRun(taskId, runId, from);
    return { ok: true };
  });
}
