import { handle, readJson, str } from "@/lib/http";
import { createWorkspace, listWorkspaces } from "@/lib/repo";

export const dynamic = "force-dynamic";

export function GET() {
  return handle(() => listWorkspaces());
}

export async function POST(req: Request) {
  return handle(async () => {
    const body = await readJson(req);
    const templateKey = typeof body.templateKey === "string" && body.templateKey ? body.templateKey : null;
    return createWorkspace({ name: str(body.name), templateKey });
  }, 201);
}
