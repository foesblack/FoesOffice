import { randomUUID } from "node:crypto";
import { getDb } from "./db";
import { BLANK_TEMPLATE, getTemplate } from "./templates";
import type {
  AgentRole,
  ChatMessage,
  ContextSources,
  FailedStage,
  Material,
  Run,
  RunMode,
  RunStatus,
  RunStep,
  StepStatus,
  TaskDetail,
  TaskStatus,
  TaskSummary,
  Workspace,
  WorkspaceSummary,
} from "./types";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const now = () => new Date().toISOString();
const id = () => randomUUID();

type Row = Record<string, unknown>;
const s = (v: unknown) => (v == null ? "" : String(v));
const sn = (v: unknown) => (v == null ? null : String(v));

function parseJson<T>(v: unknown, fallback: T): T {
  if (typeof v !== "string") return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
}

export function slugifyRole(input: string): string {
  const slug = input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return slug || "agen";
}

// ---------- Ruang kerja ----------

function toSummary(r: Row): WorkspaceSummary {
  return {
    id: s(r.id),
    name: s(r.name),
    purpose: s(r.purpose),
    templateKey: sn(r.template_key),
    archivedAt: sn(r.archived_at),
    taskCount: Number(r.task_count ?? 0),
    runningCount: Number(r.running_count ?? 0),
    createdAt: s(r.created_at),
  };
}

export function listWorkspaces(): WorkspaceSummary[] {
  const rows = getDb()
    .prepare(
      `SELECT w.*,
         (SELECT COUNT(*) FROM tasks t WHERE t.workspace_id = w.id) AS task_count,
         (SELECT COUNT(*) FROM tasks t WHERE t.workspace_id = w.id AND t.status = 'berjalan') AS running_count
       FROM workspaces w ORDER BY w.created_at ASC`,
    )
    .all() as Row[];
  return rows.map(toSummary);
}

function listAgents(workspaceId: string): AgentRole[] {
  const rows = getDb()
    .prepare("SELECT * FROM agents WHERE workspace_id = ? ORDER BY position ASC")
    .all(workspaceId) as Row[];
  return rows.map((r) => ({
    id: s(r.id),
    roleKey: s(r.role_key),
    name: s(r.name),
    description: s(r.description),
    instructions: s(r.instructions),
    position: Number(r.position),
  }));
}

export function listMaterials(workspaceId: string): Material[] {
  const rows = getDb()
    .prepare("SELECT * FROM materials WHERE workspace_id = ? ORDER BY created_at ASC")
    .all(workspaceId) as Row[];
  return rows.map((r) => ({
    id: s(r.id),
    workspaceId: s(r.workspace_id),
    title: s(r.title),
    content: s(r.content),
    createdAt: s(r.created_at),
  }));
}

export function getWorkspace(workspaceId: string): Workspace {
  const r = getDb()
    .prepare(
      `SELECT w.*,
         (SELECT COUNT(*) FROM tasks t WHERE t.workspace_id = w.id) AS task_count,
         (SELECT COUNT(*) FROM tasks t WHERE t.workspace_id = w.id AND t.status = 'berjalan') AS running_count
       FROM workspaces w WHERE w.id = ?`,
    )
    .get(workspaceId) as Row | undefined;
  if (!r) throw new HttpError(404, "Ruang kerja tidak ditemukan.");
  return {
    ...toSummary(r),
    instructions: s(r.instructions),
    exampleTasks: parseJson<string[]>(r.example_tasks, []),
    agents: listAgents(workspaceId),
    materials: listMaterials(workspaceId),
    updatedAt: s(r.updated_at),
  };
}

export function createWorkspace(input: { name: string; templateKey: string | null }): Workspace {
  const name = input.name.trim();
  if (!name) throw new HttpError(400, "Nama ruang wajib diisi.");
  if (name.length > 80) throw new HttpError(400, "Nama ruang maksimal 80 karakter.");
  const template = input.templateKey ? getTemplate(input.templateKey) : BLANK_TEMPLATE;
  if (!template) throw new HttpError(400, `Template "${input.templateKey}" tidak dikenal.`);

  const db = getDb();
  const wsId = id();
  const ts = now();
  db.transaction(() => {
    db.prepare(
      `INSERT INTO workspaces (id, name, purpose, instructions, template_key, example_tasks, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      wsId,
      name,
      template.purpose,
      template.instructions,
      template.key,
      JSON.stringify(template.exampleTasks),
      ts,
      ts,
    );
    const ins = db.prepare(
      `INSERT INTO agents (id, workspace_id, role_key, name, description, instructions, position)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    template.agents.forEach((a, i) => ins.run(id(), wsId, a.roleKey, a.name, a.description, a.instructions, i));
  })();
  return getWorkspace(wsId);
}

export interface WorkspacePatch {
  name?: string;
  purpose?: string;
  instructions?: string;
  exampleTasks?: string[];
  archived?: boolean;
  agents?: { id?: string; roleKey?: string; name: string; description?: string; instructions?: string }[];
}

export function updateWorkspace(workspaceId: string, patch: WorkspacePatch): Workspace {
  const current = getWorkspace(workspaceId);
  const db = getDb();
  const ts = now();

  const name = patch.name !== undefined ? patch.name.trim() : current.name;
  if (!name) throw new HttpError(400, "Nama ruang wajib diisi.");
  if (name.length > 80) throw new HttpError(400, "Nama ruang maksimal 80 karakter.");

  let agents = patch.agents;
  if (agents) {
    if (agents.length === 0) throw new HttpError(400, "Ruang butuh minimal satu agen.");
    if (agents.length > 12) throw new HttpError(400, "Maksimal 12 agen per ruang.");
    const seen = new Set<string>();
    agents = agents.map((a) => {
      const agentName = (a.name ?? "").trim();
      if (!agentName) throw new HttpError(400, "Nama agen wajib diisi.");
      const existing = a.id ? current.agents.find((x) => x.id === a.id) : undefined;
      let key = slugifyRole(a.roleKey?.trim() || existing?.roleKey || agentName);
      const base = key;
      let n = 2;
      while (seen.has(key)) key = `${base}_${n++}`;
      seen.add(key);
      return { ...a, name: agentName, roleKey: key };
    });
  }

  db.transaction(() => {
    db.prepare(
      `UPDATE workspaces SET name=?, purpose=?, instructions=?, example_tasks=?, archived_at=?, updated_at=? WHERE id=?`,
    ).run(
      name,
      patch.purpose !== undefined ? patch.purpose : current.purpose,
      patch.instructions !== undefined ? patch.instructions : current.instructions,
      JSON.stringify(
        patch.exampleTasks !== undefined
          ? patch.exampleTasks.map((t) => t.trim()).filter(Boolean)
          : current.exampleTasks,
      ),
      patch.archived === undefined ? current.archivedAt : patch.archived ? (current.archivedAt ?? ts) : null,
      ts,
      workspaceId,
    );
    if (agents) {
      db.prepare("DELETE FROM agents WHERE workspace_id = ?").run(workspaceId);
      const ins = db.prepare(
        `INSERT INTO agents (id, workspace_id, role_key, name, description, instructions, position)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      agents.forEach((a, i) => {
        const keepId = a.id && current.agents.some((x) => x.id === a.id) ? a.id : id();
        ins.run(keepId, workspaceId, a.roleKey, a.name, a.description ?? "", a.instructions ?? "", i);
      });
    }
  })();
  return getWorkspace(workspaceId);
}

// ---------- Bahan ----------

export const MAX_MATERIAL_CHARS = 200_000;

export function addMaterial(workspaceId: string, title: string, content: string): Material {
  getWorkspace(workspaceId);
  const t = title.trim();
  if (!t) throw new HttpError(400, "Judul bahan wajib diisi.");
  if (!content.trim()) throw new HttpError(400, "Isi bahan wajib diisi.");
  if (content.length > MAX_MATERIAL_CHARS)
    throw new HttpError(400, `Isi bahan terlalu panjang (maks ${MAX_MATERIAL_CHARS.toLocaleString("id-ID")} karakter). Pecah menjadi beberapa bahan.`);
  const m: Material = { id: id(), workspaceId, title: t, content, createdAt: now() };
  getDb()
    .prepare("INSERT INTO materials (id, workspace_id, title, content, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(m.id, m.workspaceId, m.title, m.content, m.createdAt);
  return m;
}

export function deleteMaterial(workspaceId: string, materialId: string): void {
  const res = getDb().prepare("DELETE FROM materials WHERE id = ? AND workspace_id = ?").run(materialId, workspaceId);
  if (res.changes === 0) throw new HttpError(404, "Bahan tidak ditemukan di ruang ini.");
}

// ---------- Tugas ----------

function toTaskSummary(r: Row): TaskSummary {
  return {
    id: s(r.id),
    workspaceId: s(r.workspace_id),
    title: s(r.title),
    status: s(r.status) as TaskStatus,
    createdAt: s(r.created_at),
    updatedAt: s(r.updated_at),
  };
}

export function listTasks(workspaceId: string): TaskSummary[] {
  getWorkspace(workspaceId);
  const rows = getDb()
    .prepare("SELECT * FROM tasks WHERE workspace_id = ? ORDER BY updated_at DESC")
    .all(workspaceId) as Row[];
  return rows.map(toTaskSummary);
}

export function getTaskRow(taskId: string): TaskSummary & { finalResult: string | null; openIssues: string[] } {
  const r = getDb().prepare("SELECT * FROM tasks WHERE id = ?").get(taskId) as Row | undefined;
  if (!r) throw new HttpError(404, "Tugas tidak ditemukan.");
  return { ...toTaskSummary(r), finalResult: sn(r.final_result), openIssues: parseJson<string[]>(r.open_issues, []) };
}

export function createTask(workspaceId: string, title: string): TaskSummary {
  const ws = getWorkspace(workspaceId);
  if (ws.archivedAt) throw new HttpError(409, "Ruang ini diarsipkan. Pulihkan dulu untuk menambah tugas.");
  const ts = now();
  const t = { id: id(), title: title.trim().slice(0, 120) || "Tugas baru" };
  getDb()
    .prepare("INSERT INTO tasks (id, workspace_id, title, status, created_at, updated_at) VALUES (?, ?, ?, 'baru', ?, ?)")
    .run(t.id, workspaceId, t.title, ts, ts);
  return { ...t, workspaceId, status: "baru", createdAt: ts, updatedAt: ts };
}

export function setTaskState(
  taskId: string,
  patch: { status?: TaskStatus; finalResult?: string | null; openIssues?: string[] },
): void {
  const cur = getTaskRow(taskId);
  getDb()
    .prepare("UPDATE tasks SET status=?, final_result=?, open_issues=?, updated_at=? WHERE id=?")
    .run(
      patch.status ?? cur.status,
      patch.finalResult !== undefined ? patch.finalResult : cur.finalResult,
      JSON.stringify(patch.openIssues ?? cur.openIssues),
      now(),
      taskId,
    );
}

export function addMessage(taskId: string, sender: "user" | "leader", content: string, runId: string | null = null): ChatMessage {
  const task = getTaskRow(taskId);
  const m: ChatMessage = { id: id(), taskId, sender, content, runId, createdAt: now() };
  getDb()
    .prepare("INSERT INTO messages (id, task_id, workspace_id, sender, content, run_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(m.id, taskId, task.workspaceId, sender, content, runId, m.createdAt);
  return m;
}

export function listMessages(taskId: string, workspaceId: string): ChatMessage[] {
  const rows = getDb()
    .prepare("SELECT * FROM messages WHERE task_id = ? AND workspace_id = ? ORDER BY created_at ASC, rowid ASC")
    .all(taskId, workspaceId) as Row[];
  return rows.map((r) => ({
    id: s(r.id),
    taskId: s(r.task_id),
    sender: s(r.sender) as "user" | "leader",
    content: s(r.content),
    runId: sn(r.run_id),
    createdAt: s(r.created_at),
  }));
}

/** Tugas lain yang sudah selesai di ruang yang sama — dipakai sebagai riwayat ruang. */
export function listRelatedFinishedTasks(workspaceId: string, excludeTaskId: string, limit = 5) {
  const rows = getDb()
    .prepare(
      `SELECT id, title, final_result FROM tasks
       WHERE workspace_id = ? AND id <> ? AND status = 'selesai' AND final_result IS NOT NULL
       ORDER BY updated_at DESC LIMIT ?`,
    )
    .all(workspaceId, excludeTaskId, limit) as Row[];
  return rows.map((r) => ({ id: s(r.id), title: s(r.title), finalResult: s(r.final_result) }));
}

// ---------- Eksekusi & langkah ----------

function toStep(r: Row): RunStep {
  return {
    id: s(r.id),
    runId: s(r.run_id),
    position: Number(r.position),
    agentRole: s(r.agent_role),
    agentName: s(r.agent_name),
    instruction: s(r.instruction),
    receivesFrom: r.receives_from == null ? null : Number(r.receives_from),
    inputPrompt: sn(r.input_prompt),
    output: sn(r.output),
    status: s(r.status) as StepStatus,
    error: sn(r.error),
    attempt: Number(r.attempt),
    startedAt: sn(r.started_at),
    finishedAt: sn(r.finished_at),
  };
}

function toRun(r: Row, steps: RunStep[]): Run {
  return {
    id: s(r.id),
    taskId: s(r.task_id),
    workspaceId: s(r.workspace_id),
    scenario: sn(r.scenario),
    triggerMessageId: s(r.trigger_message_id),
    mode: s(r.mode) as RunMode,
    status: s(r.status) as RunStatus,
    understanding: sn(r.understanding),
    failedStage: sn(r.failed_stage) as FailedStage | null,
    error: sn(r.error),
    contextSources: parseJson<ContextSources | null>(r.context_sources, null),
    createdAt: s(r.created_at),
    finishedAt: sn(r.finished_at),
    steps,
  };
}

export function listSteps(runId: string): RunStep[] {
  return (getDb().prepare("SELECT * FROM steps WHERE run_id = ? ORDER BY position ASC").all(runId) as Row[]).map(toStep);
}

export function getRun(runId: string): Run {
  const r = getDb().prepare("SELECT * FROM runs WHERE id = ?").get(runId) as Row | undefined;
  if (!r) throw new HttpError(404, "Eksekusi tidak ditemukan.");
  return toRun(r, listSteps(runId));
}

export function listRuns(taskId: string): Run[] {
  const rows = getDb().prepare("SELECT * FROM runs WHERE task_id = ? ORDER BY created_at ASC, rowid ASC").all(taskId) as Row[];
  return rows.map((r) => toRun(r, listSteps(s(r.id))));
}

export function hasActiveRun(taskId: string): boolean {
  return !!getDb()
    .prepare("SELECT 1 FROM runs WHERE task_id = ? AND status IN ('merencanakan','berjalan','merangkum') LIMIT 1")
    .get(taskId);
}

export function createRun(taskId: string, triggerMessageId: string, mode: RunMode, scenario: string | null = null): Run {
  const task = getTaskRow(taskId);
  const runId = id();
  getDb()
    .prepare(
      `INSERT INTO runs (id, task_id, workspace_id, trigger_message_id, mode, status, scenario, created_at)
       VALUES (?, ?, ?, ?, ?, 'merencanakan', ?, ?)`,
    )
    .run(runId, taskId, task.workspaceId, triggerMessageId, mode, scenario, now());
  return getRun(runId);
}

export function updateRun(
  runId: string,
  patch: Partial<{
    status: RunStatus;
    understanding: string | null;
    failedStage: FailedStage | null;
    error: string | null;
    contextSources: ContextSources;
    finished: boolean;
  }>,
): void {
  const cur = getRun(runId);
  getDb()
    .prepare(
      `UPDATE runs SET status=?, understanding=?, failed_stage=?, error=?, context_sources=?, finished_at=? WHERE id=?`,
    )
    .run(
      patch.status ?? cur.status,
      patch.understanding !== undefined ? patch.understanding : cur.understanding,
      patch.failedStage !== undefined ? patch.failedStage : cur.failedStage,
      patch.error !== undefined ? patch.error : cur.error,
      JSON.stringify(patch.contextSources ?? cur.contextSources),
      patch.finished === undefined ? cur.finishedAt : patch.finished ? now() : null,
      runId,
    );
}

export function replaceSteps(
  runId: string,
  steps: { agentRole: string; agentName: string; instruction: string; receivesFrom: number | null }[],
): void {
  const run = getRun(runId);
  const task = getTaskRow(run.taskId);
  const db = getDb();
  db.transaction(() => {
    db.prepare("DELETE FROM steps WHERE run_id = ?").run(runId);
    const ins = db.prepare(
      `INSERT INTO steps (id, run_id, task_id, workspace_id, position, agent_role, agent_name, instruction, receives_from, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'menunggu')`,
    );
    steps.forEach((st, i) =>
      ins.run(id(), runId, run.taskId, task.workspaceId, i + 1, st.agentRole, st.agentName, st.instruction, st.receivesFrom),
    );
  })();
}

export function updateStep(
  stepId: string,
  patch: Partial<{
    status: StepStatus;
    inputPrompt: string | null;
    output: string | null;
    error: string | null;
    started: boolean;
    finished: boolean;
    bumpAttempt: boolean;
  }>,
): void {
  const r = getDb().prepare("SELECT * FROM steps WHERE id = ?").get(stepId) as Row | undefined;
  if (!r) throw new HttpError(404, "Langkah tidak ditemukan.");
  const cur = toStep(r);
  getDb()
    .prepare(
      `UPDATE steps SET status=?, input_prompt=?, output=?, error=?, attempt=?, started_at=?, finished_at=? WHERE id=?`,
    )
    .run(
      patch.status ?? cur.status,
      patch.inputPrompt !== undefined ? patch.inputPrompt : cur.inputPrompt,
      patch.output !== undefined ? patch.output : cur.output,
      patch.error !== undefined ? patch.error : cur.error,
      cur.attempt + (patch.bumpAttempt ? 1 : 0),
      patch.started === undefined ? cur.startedAt : patch.started ? now() : null,
      patch.finished === undefined ? cur.finishedAt : patch.finished ? now() : null,
      stepId,
    );
}

export function getTaskDetail(taskId: string): TaskDetail {
  const t = getTaskRow(taskId);
  return {
    ...t,
    messages: listMessages(taskId, t.workspaceId),
    runs: listRuns(taskId),
  };
}
