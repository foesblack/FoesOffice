import { getDb } from "./db";
import { getTaskRow, listMessages, listRuns } from "./repo";
import type { Run, RunMode } from "./types";

/**
 * Pesan antar-peserta tugas: Anda ↔ Leader ↔ agen.
 * Dicatat orkestrator TEPAT saat dikirim, memakai objek yang sama dengan yang diteruskan ke agen,
 * sehingga isi panel "Percakapan Agen" adalah instruksi/bahan/hasil yang benar-benar dipakai sistem.
 */
export type AgentMessageKind =
  | "brief" // Anda → Leader
  | "rencana" // Leader memilih agen (status)
  | "instruksi" // Leader → agen
  | "bahan" // Leader → agen, berisi instruksi + hasil agen sebelumnya yang diteruskan
  | "hasil" // agen → Leader
  | "gagal" // agen/Leader melaporkan kegagalan (status)
  | "laporan" // Leader → Anda
  | "pertanyaan" // Leader → Anda
  | "status"; // hanya status, tanpa isi

export const STATUS_KINDS: AgentMessageKind[] = ["rencana", "gagal", "status"];

export interface AgentMessage {
  id: string;
  seq: number; // id database; 0 untuk pesan turunan dari data lama
  runId: string;
  stepPosition: number | null;
  kind: AgentMessageKind;
  sender: { id: string; name: string };
  recipient: { id: string; name: string };
  summary: string;
  content: string | null;
  material: string | null;
  materialFrom: string | null;
  mode: RunMode;
  isStatus: boolean;
  derived: boolean; // true bila diturunkan dari data lama (sebelum pesan dicatat)
  createdAt: string;
}

export const LEADER = { id: "leader", name: "Leader" };
export const USER = { id: "user", name: "Anda" };

const oneLine = (t: string, n = 140) => {
  const s = t.replace(/[#*`>]/g, "").replace(/\s+/g, " ").trim();
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
};

export function recordAgentMessage(
  run: Pick<Run, "id" | "taskId" | "workspaceId" | "mode">,
  m: {
    kind: AgentMessageKind;
    sender: { id: string; name: string };
    recipient: { id: string; name: string };
    stepPosition?: number | null;
    summary?: string;
    content?: string | null;
    material?: string | null;
    materialFrom?: string | null;
  },
): void {
  const summary = m.summary ?? oneLine(m.content ?? m.kind);
  getDb()
    .prepare(
      `INSERT INTO agent_messages
        (workspace_id, task_id, run_id, step_position, kind, sender, sender_name, recipient, recipient_name,
         summary, content, material, material_from, mode, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      run.workspaceId,
      run.taskId,
      run.id,
      m.stepPosition ?? null,
      m.kind,
      m.sender.id,
      m.sender.name,
      m.recipient.id,
      m.recipient.name,
      summary,
      m.content ?? null,
      m.material ?? null,
      m.materialFrom ?? null,
      run.mode,
      new Date().toISOString(),
    );
}

type Row = {
  id: number;
  run_id: string;
  step_position: number | null;
  kind: string;
  sender: string;
  sender_name: string;
  recipient: string;
  recipient_name: string;
  summary: string;
  content: string | null;
  material: string | null;
  material_from: string | null;
  mode: RunMode;
  created_at: string;
};

function toMessage(r: Row): AgentMessage {
  const kind = r.kind as AgentMessageKind;
  return {
    id: String(r.id),
    seq: r.id,
    runId: r.run_id,
    stepPosition: r.step_position,
    kind,
    sender: { id: r.sender, name: r.sender_name },
    recipient: { id: r.recipient, name: r.recipient_name },
    summary: r.summary,
    content: r.content,
    material: r.material,
    materialFrom: r.material_from,
    mode: r.mode,
    isStatus: STATUS_KINDS.includes(kind),
    derived: false,
    createdAt: r.created_at,
  };
}

const FORWARD_RE = /## Hasil langkah \d+ \(([^)]*)\) yang diteruskan Leader kepadamu\n([\s\S]*?)\n\nKembalikan hasil kerjamu untuk Leader\.$/;

/** Untuk eksekusi lama tanpa catatan pesan: turunkan dari data langkah. Yang tidak tercatat ditampilkan sebagai status. */
function deriveFromRun(run: Run, taskId: string, workspaceId: string): AgentMessage[] {
  const out: AgentMessage[] = [];
  let n = 0;
  const base = (kind: AgentMessageKind, sender: AgentMessage["sender"], recipient: AgentMessage["recipient"], at: string | null) => ({
    id: `d-${run.id}-${n++}`,
    seq: 0,
    runId: run.id,
    stepPosition: null as number | null,
    kind,
    sender,
    recipient,
    summary: "",
    content: null as string | null,
    material: null as string | null,
    materialFrom: null as string | null,
    mode: run.mode,
    isStatus: STATUS_KINDS.includes(kind),
    derived: true,
    createdAt: at ?? run.createdAt,
  });
  const msgs = listMessages(taskId, workspaceId);
  const trigger = msgs.find((m) => m.id === run.triggerMessageId);
  if (trigger) out.push({ ...base("brief", USER, LEADER, trigger.createdAt), summary: oneLine(trigger.content), content: trigger.content });

  for (const st of run.steps) {
    const agent = { id: st.agentRole, name: st.agentName };
    if (st.startedAt) {
      const fwd = st.receivesFrom && st.inputPrompt ? FORWARD_RE.exec(st.inputPrompt) : null;
      if (st.receivesFrom && !fwd) {
        out.push({ ...base("status", LEADER, agent, st.startedAt), stepPosition: st.position, summary: `Bahan dari langkah ${st.receivesFrom} diteruskan (isi tidak tercatat).` });
      }
      out.push({
        ...base(fwd ? "bahan" : "instruksi", LEADER, agent, st.startedAt),
        stepPosition: st.position,
        summary: oneLine(st.instruction),
        content: st.instruction,
        material: fwd ? fwd[2] : null,
        materialFrom: fwd ? fwd[1] : null,
      });
    }
    if (st.status === "selesai" && st.output) {
      out.push({ ...base("hasil", agent, LEADER, st.finishedAt), stepPosition: st.position, summary: oneLine(st.output), content: st.output });
    } else if (st.status === "gagal") {
      out.push({ ...base("gagal", agent, LEADER, st.finishedAt), stepPosition: st.position, summary: st.error ?? "Langkah gagal." });
    } else if (st.status === "berjalan") {
      out.push({ ...base("status", agent, LEADER, st.startedAt), stepPosition: st.position, summary: `${st.agentName} sedang mengerjakan.` });
    }
  }
  for (const m of msgs.filter((x) => x.sender === "leader" && x.runId === run.id)) {
    const kind: AgentMessageKind = run.status === "butuh_info" ? "pertanyaan" : run.status === "gagal" ? "gagal" : "laporan";
    out.push({ ...base(kind, LEADER, USER, m.createdAt), summary: oneLine(m.content), content: kind === "gagal" ? null : m.content });
  }
  return out;
}

/**
 * Pesan untuk satu tugas, urut sesuai pengiriman.
 * `after` > 0 hanya mengembalikan pesan tercatat yang lebih baru (untuk pembaruan tanpa refresh).
 */
export function listAgentMessages(taskId: string, after = 0): { messages: AgentMessage[]; lastId: number } {
  const task = getTaskRow(taskId);
  const rows = getDb()
    .prepare("SELECT * FROM agent_messages WHERE task_id = ? AND workspace_id = ? AND id > ? ORDER BY id ASC")
    .all(taskId, task.workspaceId, after) as Row[];
  const lastRow = getDb().prepare("SELECT MAX(id) AS id FROM agent_messages WHERE task_id = ?").get(taskId) as { id: number | null };
  const recorded = rows.map(toMessage);
  if (after > 0) return { messages: recorded, lastId: lastRow.id ?? after };

  // Gabungkan dengan eksekusi lama yang belum punya catatan pesan.
  const recordedRuns = new Set(
    (getDb().prepare("SELECT DISTINCT run_id FROM agent_messages WHERE task_id = ?").all(taskId) as { run_id: string }[]).map((r) => r.run_id),
  );
  const all: AgentMessage[] = [];
  for (const run of listRuns(taskId)) {
    if (recordedRuns.has(run.id)) all.push(...recorded.filter((m) => m.runId === run.id));
    else all.push(...deriveFromRun(run, taskId, task.workspaceId));
  }
  return { messages: all, lastId: lastRow.id ?? 0 };
}
