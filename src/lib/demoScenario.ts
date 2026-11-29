import { getDb } from "./db";
import { lastEventId } from "./events";
import { startTask } from "./orchestrator";
import { addMaterial, createWorkspace, getWorkspace, updateWorkspace } from "./repo";
import { DEMO_OFFICE_TEMPLATE } from "./templates";

export const OFFICE_DEMO_BRIEF = "[Mode Demo] Siapkan laporan singkat tentang tren video pendek minggu ini.";

/**
 * Menjalankan skenario "Mode Demo" Kantor Virtual: Leader → Riset → Penulis → laporan.
 * Selalu memakai mode demo (tanpa kredensial), di ruang khusus agar ruang Anda tidak tercampur.
 */
export function runOfficeDemo(): { workspaceId: string; taskId: string; reused: boolean; startEventId: number | null } {
  const db = getDb();
  const row = db
    .prepare("SELECT id FROM workspaces WHERE template_key = ? ORDER BY archived_at IS NOT NULL, created_at ASC LIMIT 1")
    .get(DEMO_OFFICE_TEMPLATE.key) as { id: string } | undefined;

  let wsId: string;
  if (row) {
    wsId = row.id;
    if (getWorkspace(wsId).archivedAt) updateWorkspace(wsId, { archived: false });
  } else {
    const ws = createWorkspace({ name: DEMO_OFFICE_TEMPLATE.name, templateKey: DEMO_OFFICE_TEMPLATE.key });
    addMaterial(
      ws.id,
      "Catatan tren (contoh)",
      "Contoh catatan untuk Mode Demo: durasi 30–50 detik, hook cepat, teks di layar, konten berseri.",
    );
    wsId = ws.id;
  }

  const running = db
    .prepare(
      `SELECT r.task_id FROM runs r WHERE r.workspace_id = ? AND r.status IN ('merencanakan','berjalan','merangkum')
       ORDER BY r.created_at DESC LIMIT 1`,
    )
    .get(wsId) as { task_id: string } | undefined;
  if (running) return { workspaceId: wsId, taskId: running.task_id, reused: true, startEventId: null };

  // Id kejadian sebelum skenario dimulai, agar kantor bisa memutar animasi sejak awal.
  const startEventId = lastEventId(wsId);
  const { taskId } = startTask(wsId, OFFICE_DEMO_BRIEF, { mode: "demo", scenario: "kantor" });
  return { workspaceId: wsId, taskId, reused: false, startEventId };
}
