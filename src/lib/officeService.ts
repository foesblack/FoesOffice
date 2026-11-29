import { getDb } from "./db";
import { lastEventId, recentEvents } from "./events";
import { deriveOffice, type OfficeSnapshot } from "./office";
import { getTaskRow, getWorkspace, HttpError, listMessages, listRuns } from "./repo";

/** Hanya membaca data. Membuka kantor tidak pernah membuat tugas atau eksekusi baru. */
export function getOfficeSnapshot(workspaceId: string, requestedTaskId?: string | null): OfficeSnapshot {
  const ws = getWorkspace(workspaceId);
  let taskId: string | null = null;
  if (requestedTaskId) {
    const t = getTaskRow(requestedTaskId);
    if (t.workspaceId !== ws.id) throw new HttpError(404, "Tugas tidak ada di ruang ini.");
    taskId = t.id;
  } else {
    // Ikuti tugas yang sedang berjalan; jika tidak ada, tugas yang terakhir berubah.
    const row = getDb()
      .prepare(
        `SELECT id FROM tasks WHERE workspace_id = ?
         ORDER BY (status = 'berjalan') DESC, updated_at DESC LIMIT 1`,
      )
      .get(ws.id) as { id: string } | undefined;
    taskId = row?.id ?? null;
  }

  let focus = null;
  if (taskId) {
    const task = getTaskRow(taskId);
    const runs = listRuns(taskId);
    const msgs = listMessages(taskId, ws.id).filter((m) => m.sender === "leader");
    focus = { task, run: runs[runs.length - 1] ?? null, lastLeaderMessage: msgs[msgs.length - 1]?.content ?? null };
  }
  return {
    workspace: { id: ws.id, name: ws.name, archived: !!ws.archivedAt, templateKey: ws.templateKey },
    ...deriveOffice(ws.agents, focus),
    lastEventId: lastEventId(ws.id),
    recent: taskId ? recentEvents(ws.id, 40).filter((e) => e.taskId === taskId).slice(-8) : [],
  };
}
