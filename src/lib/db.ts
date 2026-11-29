import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

// Skema awal (versi 1). Setiap baris data milik tepat satu ruang kerja
// (workspace_id). Trigger di bawah menolak data yang ruangnya tidak cocok
// dengan tugasnya, sebagai pengaman tambahan untuk isolasi konteks.
// Perubahan berikutnya ditambahkan sebagai MIGRATIONS agar data lama tetap utuh.
export const SCHEMA_V1_SQL = `
CREATE TABLE IF NOT EXISTS schema_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspaces (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  purpose       TEXT NOT NULL DEFAULT '',
  instructions  TEXT NOT NULL DEFAULT '',
  template_key  TEXT,
  example_tasks TEXT NOT NULL DEFAULT '[]',
  archived_at   TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agents (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  role_key     TEXT NOT NULL,
  name         TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  position     INTEGER NOT NULL DEFAULT 0,
  UNIQUE (workspace_id, role_key)
);

CREATE TABLE IF NOT EXISTS materials (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  content      TEXT NOT NULL,
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('baru','berjalan','selesai','butuh_info','gagal')),
  final_result TEXT,
  open_issues  TEXT NOT NULL DEFAULT '[]',
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id           TEXT PRIMARY KEY,
  task_id      TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  sender       TEXT NOT NULL CHECK (sender IN ('user','leader')),
  content      TEXT NOT NULL,
  run_id       TEXT,
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  id                 TEXT PRIMARY KEY,
  task_id            TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  workspace_id       TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  trigger_message_id TEXT NOT NULL REFERENCES messages(id),
  mode               TEXT NOT NULL CHECK (mode IN ('live','demo')),
  status             TEXT NOT NULL CHECK (status IN ('merencanakan','berjalan','merangkum','selesai','butuh_info','gagal')),
  understanding      TEXT,
  failed_stage       TEXT CHECK (failed_stage IN ('rencana','langkah','ringkasan')),
  error              TEXT,
  context_sources    TEXT,
  created_at         TEXT NOT NULL,
  finished_at        TEXT
);

CREATE TABLE IF NOT EXISTS steps (
  id            TEXT PRIMARY KEY,
  run_id        TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  task_id       TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  position      INTEGER NOT NULL CHECK (position BETWEEN 1 AND 5),
  agent_role    TEXT NOT NULL,
  agent_name    TEXT NOT NULL,
  instruction   TEXT NOT NULL,
  receives_from INTEGER,
  input_prompt  TEXT,
  output        TEXT,
  status        TEXT NOT NULL CHECK (status IN ('menunggu','berjalan','selesai','gagal')),
  error         TEXT,
  attempt       INTEGER NOT NULL DEFAULT 0,
  started_at    TEXT,
  finished_at   TEXT,
  UNIQUE (run_id, position),
  CHECK (receives_from IS NULL OR (receives_from >= 1 AND receives_from < position))
);

CREATE INDEX IF NOT EXISTS idx_agents_ws    ON agents(workspace_id, position);
CREATE INDEX IF NOT EXISTS idx_materials_ws ON materials(workspace_id, created_at);
CREATE INDEX IF NOT EXISTS idx_tasks_ws     ON tasks(workspace_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_messages_tk  ON messages(task_id, created_at);
CREATE INDEX IF NOT EXISTS idx_runs_tk      ON runs(task_id, created_at);
CREATE INDEX IF NOT EXISTS idx_steps_run    ON steps(run_id, position);

CREATE TRIGGER IF NOT EXISTS messages_same_workspace
BEFORE INSERT ON messages
WHEN (SELECT workspace_id FROM tasks WHERE id = NEW.task_id) IS NOT NEW.workspace_id
BEGIN SELECT RAISE(ABORT, 'messages.workspace_id tidak cocok dengan tugas'); END;

CREATE TRIGGER IF NOT EXISTS runs_same_workspace
BEFORE INSERT ON runs
WHEN (SELECT workspace_id FROM tasks WHERE id = NEW.task_id) IS NOT NEW.workspace_id
BEGIN SELECT RAISE(ABORT, 'runs.workspace_id tidak cocok dengan tugas'); END;

CREATE TRIGGER IF NOT EXISTS steps_same_workspace
BEFORE INSERT ON steps
WHEN (SELECT workspace_id FROM runs WHERE id = NEW.run_id) IS NOT NEW.workspace_id
BEGIN SELECT RAISE(ABORT, 'steps.workspace_id tidak cocok dengan eksekusi'); END;
`;

/** Migrasi berurutan. Indeks 0 = migrasi ke versi 2, dst. Hanya menambah, tidak menghapus data. */
const MIGRATIONS: string[] = [
  // v2: kejadian tugas untuk Kantor Virtual + penanda skenario demo.
  `
  ALTER TABLE runs ADD COLUMN scenario TEXT;

  CREATE TABLE IF NOT EXISTS task_events (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    task_id      TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    run_id       TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    type         TEXT NOT NULL,
    payload      TEXT NOT NULL DEFAULT '{}',
    created_at   TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_events_ws ON task_events(workspace_id, id);

  CREATE TRIGGER IF NOT EXISTS events_same_workspace
  BEFORE INSERT ON task_events
  WHEN (SELECT workspace_id FROM runs WHERE id = NEW.run_id) IS NOT NEW.workspace_id
  BEGIN SELECT RAISE(ABORT, 'task_events.workspace_id tidak cocok dengan eksekusi'); END;
  `,
  // v3: pesan Leader ↔ agen yang benar-benar dikirim sistem (panel Percakapan Agen).
  `
  CREATE TABLE IF NOT EXISTS agent_messages (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id   TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    task_id        TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    run_id         TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    step_position  INTEGER,
    kind           TEXT NOT NULL,
    sender         TEXT NOT NULL,
    sender_name    TEXT NOT NULL,
    recipient      TEXT NOT NULL,
    recipient_name TEXT NOT NULL,
    summary        TEXT NOT NULL,
    content        TEXT,
    material       TEXT,
    material_from  TEXT,
    mode           TEXT NOT NULL CHECK (mode IN ('live','demo')),
    created_at     TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_agent_messages_task ON agent_messages(task_id, id);

  CREATE TRIGGER IF NOT EXISTS agent_messages_same_workspace
  BEFORE INSERT ON agent_messages
  WHEN (SELECT workspace_id FROM runs WHERE id = NEW.run_id) IS NOT NEW.workspace_id
  BEGIN SELECT RAISE(ABORT, 'agent_messages.workspace_id tidak cocok dengan eksekusi'); END;
  `,
];

export const SCHEMA_VERSION = 1 + MIGRATIONS.length;

export function migrate(db: Database.Database): void {
  db.exec(SCHEMA_V1_SQL);
  db.prepare("INSERT OR IGNORE INTO schema_meta(key, value) VALUES ('version', '1')").run();
  const current = Number((db.prepare("SELECT value FROM schema_meta WHERE key='version'").get() as { value: string }).value);
  for (let v = current + 1; v <= SCHEMA_VERSION; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v - 2]);
      db.prepare("UPDATE schema_meta SET value=? WHERE key='version'").run(String(v));
    })();
  }
}

function open(): Database.Database {
  const file = process.env.DATABASE_PATH ?? path.join(process.cwd(), "data", "ruang-kerja.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  migrate(db);

  // Eksekusi yang masih "berjalan" saat server dimulai berarti prosesnya
  // terhenti di tengah jalan. Tandai gagal agar bisa dicoba ulang dari tahap itu.
  const now = new Date().toISOString();
  const recover = db.transaction(() => {
    const msg = "Server berhenti saat tahap ini berjalan. Coba ulang dari tahap ini.";
    const stuck = db
      .prepare("SELECT id, task_id, workspace_id FROM runs WHERE status IN ('merencanakan','berjalan','merangkum')")
      .all() as { id: string; task_id: string; workspace_id: string }[];
    const ev = db.prepare(
      "INSERT INTO task_events (workspace_id, task_id, run_id, type, payload, created_at) VALUES (?, ?, ?, 'tugas_gagal', ?, ?)",
    );
    for (const r of stuck) ev.run(r.workspace_id, r.task_id, r.id, JSON.stringify({ stage: "langkah", error: msg }), now);
    db.prepare("UPDATE steps SET status='gagal', error=?, finished_at=? WHERE status='berjalan'").run(msg, now);
    db.prepare(
      `UPDATE runs SET
         failed_stage = CASE status WHEN 'merencanakan' THEN 'rencana' WHEN 'merangkum' THEN 'ringkasan' ELSE 'langkah' END,
         status='gagal', error=?, finished_at=?
       WHERE status IN ('merencanakan','berjalan','merangkum')`,
    ).run(msg, now);
    db.prepare("UPDATE tasks SET status='gagal', updated_at=? WHERE status='berjalan'").run(now);
  });
  recover();
  return db;
}

const globalForDb = globalThis as unknown as { __ruangKerjaDb?: Database.Database };

export function getDb(): Database.Database {
  if (!globalForDb.__ruangKerjaDb) globalForDb.__ruangKerjaDb = open();
  return globalForDb.__ruangKerjaDb;
}
