import { getDb } from "./db";

/**
 * Kejadian tugas yang dicatat backend saat orkestrasi berjalan.
 * Kantor Virtual memutar animasi HANYA dari kejadian ini (dan status di database),
 * jadi tampilan selalu mencerminkan eksekusi nyata atau demo yang berlabel.
 */
export type TaskEventType =
  | "tugas_dimulai" // pengguna memberi brief, eksekusi baru dibuat
  | "rencana_siap" // Leader memilih agen
  | "langkah_mulai" // agen mulai bekerja di mejanya
  | "langkah_selesai" // agen mengembalikan hasil ke Leader
  | "serah_terima" // Leader meneruskan hasil satu agen ke agen berikutnya
  | "langkah_gagal"
  | "coba_ulang"
  | "butuh_info"
  | "tugas_gagal"
  | "laporan_siap";

export interface TaskEventPayload {
  brief?: string;
  mode?: "demo" | "live";
  scenario?: string | null;
  steps?: { position: number; role: string; name: string; receivesFrom: number | null }[];
  position?: number;
  role?: string;
  name?: string;
  fromPosition?: number;
  fromRole?: string;
  fromName?: string;
  excerpt?: string;
  error?: string;
  stage?: string;
  question?: string;
}

export interface TaskEvent {
  id: number;
  workspaceId: string;
  taskId: string;
  runId: string;
  type: TaskEventType;
  payload: TaskEventPayload;
  createdAt: string;
}

export function emitEvent(
  e: { workspaceId: string; taskId: string; runId: string; type: TaskEventType; payload?: TaskEventPayload },
): void {
  getDb()
    .prepare("INSERT INTO task_events (workspace_id, task_id, run_id, type, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(e.workspaceId, e.taskId, e.runId, e.type, JSON.stringify(e.payload ?? {}), new Date().toISOString());
}

type Row = { id: number; workspace_id: string; task_id: string; run_id: string; type: string; payload: string; created_at: string };

function toEvent(r: Row): TaskEvent {
  let payload: TaskEventPayload = {};
  try {
    payload = JSON.parse(r.payload);
  } catch {
    /* payload rusak diabaikan */
  }
  return {
    id: r.id,
    workspaceId: r.workspace_id,
    taskId: r.task_id,
    runId: r.run_id,
    type: r.type as TaskEventType,
    payload,
    createdAt: r.created_at,
  };
}

export function listEvents(workspaceId: string, afterId: number, limit = 200): TaskEvent[] {
  const rows = getDb()
    .prepare("SELECT * FROM task_events WHERE workspace_id = ? AND id > ? ORDER BY id ASC LIMIT ?")
    .all(workspaceId, afterId, limit) as Row[];
  return rows.map(toEvent);
}

export function lastEventId(workspaceId: string): number {
  const r = getDb().prepare("SELECT MAX(id) AS id FROM task_events WHERE workspace_id = ?").get(workspaceId) as { id: number | null };
  return r.id ?? 0;
}

export function recentEvents(workspaceId: string, limit = 8): TaskEvent[] {
  const rows = getDb()
    .prepare("SELECT * FROM task_events WHERE workspace_id = ? ORDER BY id DESC LIMIT ?")
    .all(workspaceId, limit) as Row[];
  return rows.map(toEvent).reverse();
}
