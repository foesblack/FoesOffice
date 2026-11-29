import { handle } from "@/lib/http";
import { getOfficeSnapshot } from "@/lib/officeService";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  const taskId = new URL(req.url).searchParams.get("taskId");
  return handle(() => getOfficeSnapshot(id, taskId));
}
