import { activeMode } from "@/lib/orchestrator";
import { handle } from "@/lib/http";

export const dynamic = "force-dynamic";

export function GET() {
  return handle(() => ({
    mode: activeMode(),
    model: activeMode() === "live" ? process.env.ANTHROPIC_MODEL || "claude-opus-5-5" : null,
  }));
}
