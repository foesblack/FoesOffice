import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rk-test-"));
process.env.DATABASE_PATH = path.join(dir, "test.db");

test("konteks tugas hanya berisi data dari ruangnya sendiri", async () => {
  const repo = await import("../../src/lib/repo");
  const { buildContext } = await import("../../src/lib/orchestrator");
  const { leaderPlanPrompt } = await import("../../src/lib/prompts");
  const { getDb } = await import("../../src/lib/db");

  const rex = repo.createWorkspace({ name: "REXLOX YouTube", templateKey: "rexlox" });
  const cari = repo.createWorkspace({ name: "Riwayat Pencarian", templateKey: null });
  repo.addMaterial(rex.id, "Naskah rahasia", "KODE-REXLOX-777 isi naskah");
  repo.addMaterial(cari.id, "Ekspor pencarian", "kata kunci: resep rendang");
  const rexTask = repo.createTask(rex.id, "Naskah EP");
  repo.addMessage(rexTask.id, "user", "Chat REXLOX: CHAT-REXLOX-999");
  const t = repo.createTask(cari.id, "Rangkum");
  repo.addMessage(t.id, "user", "Rangkum pencarian saya");

  const { ctx, sources } = buildContext(t.id);
  const prompt = leaderPlanPrompt(ctx);
  assert.equal(sources.workspaceId, cari.id);
  assert.deepEqual(sources.materials.map((m) => m.title), ["Ekspor pencarian"]);
  assert.ok(prompt.includes("resep rendang"));
  assert.ok(!prompt.includes("KODE-REXLOX-777"));
  assert.ok(!prompt.includes("CHAT-REXLOX-999"));
  assert.ok(ctx.agents.every((a) => ["analis", "penulis", "reviewer"].includes(a.roleKey)));

  // Trigger database menolak pesan yang ruangnya tidak cocok dengan tugas.
  assert.throws(() =>
    getDb()
      .prepare("INSERT INTO messages (id, task_id, workspace_id, sender, content, created_at) VALUES ('x', ?, ?, 'user', 'bocor', 'now')")
      .run(t.id, rex.id),
  );
});
