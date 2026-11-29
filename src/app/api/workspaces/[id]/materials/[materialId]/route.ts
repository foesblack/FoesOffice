import { handle } from "@/lib/http";
import { deleteMaterial } from "@/lib/repo";

type Ctx = { params: Promise<{ id: string; materialId: string }> };

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id, materialId } = await params;
  return handle(() => {
    deleteMaterial(id, materialId);
    return { ok: true };
  });
}
