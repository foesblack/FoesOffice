import { handle, readJson, str } from "@/lib/http";
import { addMaterial, listMaterials } from "@/lib/repo";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(() => listMaterials(id));
}

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(async () => {
    const b = await readJson(req);
    return addMaterial(id, str(b.title), str(b.content));
  }, 201);
}
