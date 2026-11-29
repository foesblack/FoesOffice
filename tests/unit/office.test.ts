import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rk-office-"));
process.env.DATABASE_PATH = path.join(dir, "office.db");
process.env.DEMO_DELAY_MS = "5";
process.env.DEMO_SCENARIO_DELAY_MS = "5";
delete process.env.ANTHROPIC_API_KEY;

async function waitDone(getStatus: () => string) {
  for (let i = 0; i < 400; i++) {
    if (getStatus() !== "berjalan") return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("tugas tidak selesai");
}

test("migrasi v1 → versi terbaru mempertahankan data lama", async () => {
  const file = path.join(dir, "legacy.db");
  const { SCHEMA_V1_SQL, migrate, SCHEMA_VERSION } = await import("../../src/lib/db");
  const old = new Database(file);
  old.exec(SCHEMA_V1_SQL);
  old.prepare("INSERT INTO schema_meta(key, value) VALUES ('version', '1')").run();
  old.prepare("INSERT INTO workspaces (id, name, created_at, updated_at) VALUES ('w1', 'Ruang Lama', 'x', 'x')").run();
  old.prepare("INSERT INTO tasks (id, workspace_id, title, status, created_at, updated_at) VALUES ('t1', 'w1', 'Tugas lama', 'selesai', 'x', 'x')").run();
  old.close();

  const db = new Database(file);
  migrate(db);
  assert.equal((db.prepare("SELECT value FROM schema_meta WHERE key='version'").get() as { value: string }).value, String(SCHEMA_VERSION));
  assert.equal((db.prepare("SELECT title FROM tasks WHERE id='t1'").get() as { title: string }).title, "Tugas lama");
  assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE name='task_events'").get());
  migrate(db); // idempoten
  db.close();
});

test("skenario Mode Demo mencatat kejadian Leader → Riset → Penulis → laporan", async () => {
  const { runOfficeDemo } = await import("../../src/lib/demoScenario");
  const { getTaskRow } = await import("../../src/lib/repo");
  const { listEvents } = await import("../../src/lib/events");
  const { getOfficeSnapshot } = await import("../../src/lib/officeService");

  const r = runOfficeDemo();
  // Klik kedua saat masih berjalan tidak membuat tugas baru.
  assert.equal(runOfficeDemo().taskId, r.taskId);
  await waitDone(() => getTaskRow(r.taskId).status);

  const ev = listEvents(r.workspaceId, 0).filter((e) => e.taskId === r.taskId);
  const seq = ev.map((e) => `${e.type}${e.payload.role ? `:${e.payload.role}` : ""}`);
  assert.deepEqual(seq, [
    "tugas_dimulai",
    "rencana_siap",
    "langkah_mulai:riset",
    "langkah_selesai:riset",
    "serah_terima:penulis",
    "langkah_mulai:penulis",
    "langkah_selesai:penulis",
    "laporan_siap",
  ]);
  assert.equal(ev[0].payload.mode, "demo");
  assert.equal(ev[4].payload.fromRole, "riset");

  const snap = getOfficeSnapshot(r.workspaceId);
  assert.equal(snap.leader.pose, "laporan");
  assert.equal(snap.focus?.scenario, "kantor");
  assert.ok(snap.agents.find((a) => a.roleKey === "riset")?.output?.includes("Riset"));
  assert.equal(snap.lastEventId, ev[ev.length - 1].id);
});

test("membaca snapshot kantor tidak membuat tugas atau eksekusi", async () => {
  const { getDb } = await import("../../src/lib/db");
  const { createWorkspace } = await import("../../src/lib/repo");
  const { getOfficeSnapshot } = await import("../../src/lib/officeService");
  const count = () => (getDb().prepare("SELECT (SELECT COUNT(*) FROM tasks) + (SELECT COUNT(*) FROM runs) + (SELECT COUNT(*) FROM task_events) AS n").get() as { n: number }).n;
  const ws = createWorkspace({ name: "Riwayat Pencarian", templateKey: null });
  const before = count();
  const s = getOfficeSnapshot(ws.id);
  getOfficeSnapshot(ws.id);
  assert.equal(count(), before);
  assert.equal(s.focus, null);
  assert.deepEqual(s.agents.map((a) => a.pose), ["santai", "santai", "santai"]);
});

test("langkah gagal → kejadian gagal dan status perlu perhatian", async () => {
  const { createWorkspace, getTaskRow } = await import("../../src/lib/repo");
  const { startTask } = await import("../../src/lib/orchestrator");
  const { listEvents } = await import("../../src/lib/events");
  const { getOfficeSnapshot } = await import("../../src/lib/officeService");
  const ws = createWorkspace({ name: "Uji Gagal", templateKey: null });
  const { taskId } = startTask(ws.id, "Tulis ringkasan pendek lalu minta reviewer memeriksanya #uji-gagal");
  await waitDone(() => getTaskRow(taskId).status);
  const types = listEvents(ws.id, 0).map((e) => e.type);
  assert.ok(types.includes("langkah_gagal") && types.includes("tugas_gagal"));
  assert.ok(!types.includes("laporan_siap"));
  const snap = getOfficeSnapshot(ws.id);
  assert.equal(snap.leader.pose, "perhatian");
  assert.equal(snap.agents.find((a) => a.roleKey === "reviewer")?.pose, "perhatian");
  assert.ok(!snap.agents.some((a) => a.pose === "mengetik"));
});

test("rute avatar lewat lorong, tidak menembus meja", async () => {
  const { buildLayout, route } = await import("../../src/components/office/layout");
  const L = buildLayout(["a", "b", "c", "d"]);
  const p = route(L, L.lounge.spots[0], L.desks[3].seat);
  assert.deepEqual(p[0], L.lounge.spots[0]);
  assert.deepEqual(p[p.length - 1], L.desks[3].seat);
  for (let i = 1; i < p.length; i++) {
    assert.ok(p[i].gx === p[i - 1].gx || p[i].gy === p[i - 1].gy, "segmen harus lurus searah sumbu");
  }
});

test("Percakapan Agen memuat instruksi & hasil yang benar-benar dikirim, urut pengiriman", async () => {
  const { runOfficeDemo } = await import("../../src/lib/demoScenario");
  const { getTaskRow, listRuns } = await import("../../src/lib/repo");
  const { listAgentMessages } = await import("../../src/lib/agentMessages");
  const { getDb } = await import("../../src/lib/db");

  const r = runOfficeDemo();
  await waitDone(() => getTaskRow(r.taskId).status);
  const { messages, lastId } = listAgentMessages(r.taskId);
  assert.deepEqual(
    messages.map((m) => `${m.sender.id}>${m.recipient.id}:${m.kind}`),
    ["user>leader:brief", "leader>tim:rencana", "leader>riset:instruksi", "riset>leader:hasil", "leader>penulis:bahan", "penulis>leader:hasil", "leader>user:laporan"],
  );
  assert.ok(messages.every((m) => m.mode === "demo" && !m.derived));
  assert.ok(messages.find((m) => m.kind === "rencana")?.isStatus);

  const [riset, penulis] = listRuns(r.taskId)[0].steps;
  const bahan = messages.find((m) => m.kind === "bahan")!;
  assert.equal(bahan.material, riset.output, "bahan = hasil Riset");
  assert.equal(bahan.materialFrom, "Riset");
  assert.equal(bahan.content, penulis.instruction);
  assert.ok(penulis.inputPrompt?.includes(bahan.material!), "bahan ada di input yang diterima Penulis");
  assert.equal(messages.find((m) => m.sender.id === "penulis")?.content, penulis.output);

  // Pembaruan bertahap: setelah id terakhir tidak ada pesan baru.
  assert.deepEqual(listAgentMessages(r.taskId, lastId).messages, []);

  // Data lama tanpa catatan pesan: diturunkan dari langkah; bahan diambil dari input yang tersimpan.
  getDb().prepare("DELETE FROM agent_messages WHERE task_id = ?").run(r.taskId);
  const derived = listAgentMessages(r.taskId).messages;
  assert.ok(derived.every((m) => m.derived));
  assert.equal(derived.find((m) => m.kind === "bahan")?.material, riset.output);
});
