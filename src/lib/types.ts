// Tipe bersama antara server dan klien.

export type TaskStatus = "baru" | "berjalan" | "selesai" | "butuh_info" | "gagal";
export type RunStatus = "merencanakan" | "berjalan" | "merangkum" | "selesai" | "butuh_info" | "gagal";
export type StepStatus = "menunggu" | "berjalan" | "selesai" | "gagal";
export type RunMode = "live" | "demo";
export type FailedStage = "rencana" | "langkah" | "ringkasan";

export interface AgentRole {
  id: string;
  roleKey: string;
  name: string;
  description: string;
  instructions: string;
  position: number;
}

export interface Material {
  id: string;
  workspaceId: string;
  title: string;
  content: string;
  createdAt: string;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  purpose: string;
  templateKey: string | null;
  archivedAt: string | null;
  taskCount: number;
  runningCount: number;
  createdAt: string;
}

export interface Workspace extends WorkspaceSummary {
  instructions: string;
  exampleTasks: string[];
  agents: AgentRole[];
  materials: Material[];
  updatedAt: string;
}

export interface TaskSummary {
  id: string;
  workspaceId: string;
  title: string;
  status: TaskStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  taskId: string;
  sender: "user" | "leader";
  content: string;
  runId: string | null;
  createdAt: string;
}

export interface ContextSources {
  workspaceId: string;
  workspaceName: string;
  materials: { id: string; title: string }[];
  messageCount: number;
  relatedTasks: { id: string; title: string }[];
}

export interface RunStep {
  id: string;
  runId: string;
  position: number;
  agentRole: string;
  agentName: string;
  instruction: string;
  receivesFrom: number | null;
  inputPrompt: string | null;
  output: string | null;
  status: StepStatus;
  error: string | null;
  attempt: number;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface Run {
  id: string;
  taskId: string;
  workspaceId: string;
  /** Diisi untuk skenario demo bawaan (mis. "kantor"). */
  scenario: string | null;
  triggerMessageId: string;
  mode: RunMode;
  status: RunStatus;
  understanding: string | null;
  failedStage: FailedStage | null;
  error: string | null;
  contextSources: ContextSources | null;
  createdAt: string;
  finishedAt: string | null;
  steps: RunStep[];
}

export interface TaskDetail extends TaskSummary {
  finalResult: string | null;
  openIssues: string[];
  messages: ChatMessage[];
  runs: Run[];
}

export interface TemplateInfo {
  key: string;
  name: string;
  tagline: string;
  purpose: string;
  agents: { name: string; description: string }[];
}

export const MAX_AGENT_STEPS = 5;
