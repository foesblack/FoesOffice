import type { RawPlan, RawSummary, PlannedStep } from "../plan";
import type { WorkspaceContext } from "../prompts";
import type { AgentRole, RunMode } from "../types";

export interface AgentCall {
  ctx: WorkspaceContext;
  agent: AgentRole;
  step: PlannedStep & { position: number };
  totalSteps: number;
  forwarded: { position: number; agentName: string; output: string } | null;
  system: string;
  prompt: string;
  attempt: number;
  /** Pesan pengguna yang memicu eksekusi ini. */
  triggerMessage: string;
}

export interface LeaderProvider {
  mode: RunMode;
  plan(ctx: WorkspaceContext, system: string, prompt: string): Promise<RawPlan>;
  runAgent(call: AgentCall): Promise<string>;
  summarize(
    ctx: WorkspaceContext,
    system: string,
    prompt: string,
    results: { position: number; agentName: string; agentRole: string; output: string }[],
  ): Promise<RawSummary>;
}
