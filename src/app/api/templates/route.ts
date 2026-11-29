import { handle } from "@/lib/http";
import { TEMPLATES } from "@/lib/templates";
import type { TemplateInfo } from "@/lib/types";

export function GET() {
  return handle((): TemplateInfo[] =>
    TEMPLATES.map((t) => ({
      key: t.key,
      name: t.name,
      tagline: t.tagline,
      purpose: t.purpose,
      agents: t.agents.map((a) => ({ name: a.name, description: a.description })),
    })),
  );
}
