import { handle, readJson } from "@/lib/http";
import { getWorkspace, HttpError, updateWorkspace, type WorkspacePatch } from "@/lib/repo";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(() => getWorkspace(id));
}

export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(async () => {
    const b = await readJson(req);
    const patch: WorkspacePatch = {};
    for (const k of ["name", "purpose", "instructions"] as const) {
      if (b[k] !== undefined) {
        if (typeof b[k] !== "string") throw new HttpError(400, `${k} harus berupa teks.`);
        patch[k] = b[k] as string;
      }
    }
    if (b.archived !== undefined) patch.archived = Boolean(b.archived);
    if (b.exampleTasks !== undefined) {
      if (!Array.isArray(b.exampleTasks)) throw new HttpError(400, "exampleTasks harus berupa daftar.");
      patch.exampleTasks = b.exampleTasks.map(String);
    }
    if (b.agents !== undefined) {
      if (!Array.isArray(b.agents)) throw new HttpError(400, "agents harus berupa daftar.");
      patch.agents = b.agents.map((a: Record<string, unknown>) => ({
        id: typeof a.id === "string" ? a.id : undefined,
        roleKey: typeof a.roleKey === "string" ? a.roleKey : undefined,
        name: String(a.name ?? ""),
        description: String(a.description ?? ""),
        instructions: String(a.instructions ?? ""),
      }));
    }
    return updateWorkspace(id, patch);
  });
}
