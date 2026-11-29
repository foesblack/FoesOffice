// Uji Kantor Virtual lewat browser (desktop + HP) di mode demo, tanpa kredensial.
//   npm run build && npm run test:e2e:kantor
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");

const PORT = Number(process.env.E2E_PORT ?? 3124);
const BASE = `http://localhost:${PORT}`;
const ROOT = process.cwd();
const DB = path.join(ROOT, "data", "e2e-kantor.db");
const SHOTS = path.join(ROOT, "test-results");
fs.mkdirSync(SHOTS, { recursive: true });
for (const f of [DB, `${DB}-wal`, `${DB}-shm`]) fs.rmSync(f, { force: true });

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "✔" : "✘"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) throw new Error(`Gagal: ${name} ${detail}`);
}

const env = { ...process.env, DATABASE_PATH: DB, DEMO_DELAY_MS: "400", DEMO_SCENARIO_DELAY_MS: "900" };
delete env.ANTHROPIC_API_KEY;
const server = spawn(path.join(ROOT, "node_modules", ".bin", "next"), ["start", "-p", String(PORT)], { env, stdio: "pipe" });
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/status`);
      if (r.ok) return r.json();
    } catch {
      /* belum siap */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server tidak siap.\n${serverLog}`);
}
const getJson = async (url) => (await fetch(`${BASE}${url}`)).json();

async function workCount(wsId) {
  const tasks = await getJson(`/api/workspaces/${wsId}/tasks`);
  const ev = await getJson(`/api/workspaces/${wsId}/events?after=0`);
  return { tasks: tasks.length, events: ev.lastEventId };
}

// Merekam setiap perubahan status avatar (dari animasi) di halaman.
async function startRecorder(page) {
  await page.evaluate(() => {
    window.__states = [];
    const seen = {};
    const scan = () => {
      document.querySelectorAll('[data-testid^="actor-"]').forEach((el) => {
        const id = el.getAttribute("data-testid").slice(6);
        const st = el.getAttribute("data-state");
        if (st && seen[id] !== st) {
          seen[id] = st;
          window.__states.push(`${id}:${st}`);
        }
      });
    };
    scan();
    if (window.__rec) window.__rec.disconnect();
    window.__rec = new MutationObserver(scan);
    window.__rec.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-state"], childList: true });
  });
}
const states = (page) => page.evaluate(() => window.__states);
const waitState = (page, id, state, timeout = 60000) =>
  page.waitForSelector(`[data-testid="actor-${id}"][data-state="${state}"]`, { timeout });

async function tapActor(page, id, { touch = false } = {}) {
  const pos = await page.evaluate((i) => window.__kantor?.actorScreen(i), id);
  const box = await page.getByTestId("office-canvas").boundingBox();
  if (!pos || !box) throw new Error(`avatar ${id} tidak ditemukan`);
  const x = box.x + pos.x;
  const y = box.y + pos.y;
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await page.getByTestId("office-card").waitFor({ timeout: 5000 });
}

const t0 = Date.now();
let browser;
try {
  const status = await waitForServer();
  check("Server berjalan tanpa API key (mode demo)", status.mode === "demo");
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.goto(BASE);

  // A. Kantor mengikuti ruang baru buatan pengguna; membuka kantor tidak memulai pekerjaan.
  await page.getByTestId("add-workspace").click();
  await page.getByTestId("tpl-kosong").click();
  await page.getByTestId("ws-name-input").fill("Riwayat Pencarian");
  await page.getByTestId("ws-create").click();
  await page.getByTestId("ws-title").filter({ hasText: "Riwayat Pencarian" }).waitFor();
  const cari = (await getJson("/api/workspaces")).find((w) => w.name === "Riwayat Pencarian");
  const before = await workCount(cari.id);
  await page.getByTestId("view-office").click();
  await page.locator('[data-testid="office-canvas"] canvas').waitFor();
  await waitState(page, "leader", "Santai", 10000);
  const crew = await page.getByTestId("office-crew").innerText();
  check("Kantor memuat avatar Leader + agen ruang baru", ["Leader", "Analis", "Penulis", "Reviewer"].every((n) => crew.includes(n)));
  await page.reload();
  await page.locator('[data-testid="office-canvas"] canvas').waitFor();
  await page.waitForTimeout(2500);
  const after = await workCount(cari.id);
  check(
    "Membuka & me-reload kantor tidak memulai pekerjaan",
    before.tasks === after.tasks && before.events === after.events && new URL(page.url()).searchParams.get("tampilan") === "kantor",
    JSON.stringify(after),
  );
  await page.screenshot({ path: path.join(SHOTS, "kantor-1-ruang-baru.png") });

  // B. Tugas nyata dari chat → animasi dari kejadian backend (penerusan ke reviewer).
  await page.getByTestId("view-tasks").click();
  await page.getByTestId("brief-input").fill("Tulis ringkasan riwayat pencarian minggu ini lalu minta reviewer memeriksanya.");
  await page.getByTestId("brief-send").click();
  await page.getByTestId("task-title").waitFor();
  await page.getByTestId("task-open-office").click();
  await page.locator('[data-testid="office-canvas"] canvas').waitFor();
  await startRecorder(page);
  await waitState(page, "leader", "Laporan siap", 90000);
  let rec = await states(page);
  const has = (s) => rec.includes(s);
  check("Agen berjalan ke meja lalu mengetik", has("penulis:Berjalan") && has("penulis:Mengetik"), rec.filter((s) => s.startsWith("penulis")).join(" › "));
  check("Serah terima: Penulis berdiri & berjalan ke meja Reviewer", has("penulis:Menyerahkan hasil") && has("reviewer:Mengetik"));
  check("Leader menampilkan laporan setelah tugas selesai", has("leader:Menyiapkan laporan") && has("leader:Laporan siap"));
  const log = await page.getByTestId("office-log").innerText();
  check("Log kejadian backend tampil", log.includes("meneruskan hasil Penulis → Reviewer") && log.includes("Leader menampilkan laporan"));

  // C. Tugas gagal → mengetik berhenti, tampil "Perlu perhatian".
  await page.getByTestId("view-tasks").click();
  await page.getByTestId("new-task").click();
  await page.getByTestId("brief-input").fill("Tulis daftar kata kunci populer lalu minta reviewer memeriksanya #uji-gagal");
  await page.getByTestId("brief-send").click();
  await page.getByTestId("task-title").waitFor();
  await page.getByTestId("task-open-office").click();
  await page.locator('[data-testid="office-canvas"] canvas').waitFor();
  await startRecorder(page);
  await waitState(page, "leader", "Perlu perhatian", 90000);
  await waitState(page, "reviewer", "Perlu perhatian", 10000);
  rec = await states(page);
  check(
    "Gagal: reviewer berhenti mengetik dan Leader menandai perlu perhatian",
    rec.indexOf("reviewer:Mengetik") < rec.indexOf("reviewer:Perlu perhatian") &&
      (await page.getByTestId("actor-reviewer").getAttribute("data-state")) === "Perlu perhatian",
    rec.filter((s) => s.startsWith("reviewer") || s.startsWith("leader")).join(" › "),
  );
  await page.screenshot({ path: path.join(SHOTS, "kantor-2-perlu-perhatian.png") });

  // D. Skenario "Mode Demo" dari UI: Leader → Riset → Penulis → laporan.
  // Rekam jumlah pesan panel tiap 150 ms tanpa reload, untuk membuktikan panel bertambah sendiri.
  await page.evaluate(() => {
    window.__noReload = true;
    window.__counts = [];
    setInterval(() => {
      const n = document.querySelectorAll('[data-testid="agent-chat"] [data-testid="agent-msg"]').length;
      if (window.__counts[window.__counts.length - 1] !== n) window.__counts.push(n);
    }, 150);
  });
  await page.getByTestId("run-office-demo").click();
  await page.getByTestId("ws-title").filter({ hasText: "Mode Demo" }).waitFor();
  await page.locator('[data-testid="office-canvas"] canvas').waitFor();
  await page.getByTestId("actor-riset").waitFor();
  await startRecorder(page);
  await page.getByTestId("office-mode").filter({ hasText: "MODE DEMO" }).waitFor({ timeout: 10000 });
  await waitState(page, "riset", "Mengetik", 60000);
  await page.screenshot({ path: path.join(SHOTS, "kantor-3-demo-riset-mengetik.png") });

  // Saat animasi serah terima: pesan yang disorot = bahan yang benar-benar diterima Penulis.
  await waitState(page, "riset", "Menyerahkan hasil", 60000);
  const hl = page.locator('[data-testid="agent-msg"][data-highlight="true"]');
  await page.locator('[data-testid="agent-msg"][data-highlight="true"][data-kind="bahan"]').waitFor({ timeout: 5000 });
  check(
    "Saat serah terima, panel menyorot pesan Leader → Penulis berisi bahan",
    (await hl.getAttribute("data-from")) === "leader" && (await hl.getAttribute("data-to")) === "penulis",
  );
  await hl.getByTestId("msg-toggle").click();
  const shownMaterial = await hl.getByTestId("msg-material").innerText();
  await page.screenshot({ path: path.join(SHOTS, "kantor-4-demo-serah-terima.png") });
  const demoTaskId = new URL(page.url()).searchParams.get("tugas") ?? (await getJson(`/api/workspaces/${(await getJson("/api/workspaces")).find((w) => w.name.startsWith("Mode Demo")).id}/tasks`))[0].id;
  const demoDetail = await getJson(`/api/tasks/${demoTaskId}`);
  const [risetStep, penulisStep] = demoDetail.runs[demoDetail.runs.length - 1].steps;
  check(
    "Isi bahan di panel = hasil Riset = input yang diterima Penulis",
    shownMaterial.trim() === risetStep.output.trim() && penulisStep.inputPrompt.includes(risetStep.output) && shownMaterial.includes("Riset — temuan"),
    shownMaterial.slice(0, 60).replace(/\n/g, " "),
  );

  await waitState(page, "leader", "Laporan siap", 90000);
  await page.waitForTimeout(1500);
  const seq = await page.$$eval('[data-testid="agent-msg"]', (els) =>
    els.map((e) => `${e.getAttribute("data-from")}>${e.getAttribute("data-to")}:${e.getAttribute("data-kind")}`),
  );
  check(
    "Percakapan urut pengiriman: brief, rencana, Leader→Riset, Riset→Leader, Leader→Penulis (bahan), Penulis→Leader, laporan",
    JSON.stringify(seq) ===
      JSON.stringify(["user>leader:brief", "leader>tim:rencana", "leader>riset:instruksi", "riset>leader:hasil", "leader>penulis:bahan", "penulis>leader:hasil", "leader>user:laporan"]),
    seq.join(" | "),
  );
  const counts = (await page.evaluate(() => window.__counts)).filter((n) => n > 0);
  check(
    "Panel bertambah sendiri tanpa refresh halaman",
    counts.length >= 3 && counts[counts.length - 1] === 7 && counts.some((n) => n > 1 && n < 7) && (await page.evaluate(() => window.__noReload === true)),
    counts.join(" → "),
  );
  check("Semua pesan simulasi berlabel Demo", (await page.getByTestId("msg-demo").count()) === seq.length);
  const statusRows = await page.locator('[data-testid="agent-msg"].status').count();
  check("Pesan yang hanya status ditampilkan sebagai status", statusRows === 1 && (await page.locator('[data-testid="agent-msg"][data-kind="rencana"]').getByTestId("msg-toggle").count()) === 0);
  rec = await states(page);
  const order = ["leader:Menyerahkan brief", "riset:Mengetik", "riset:Menyerahkan hasil", "penulis:Mengetik", "penulis:Menyerahkan hasil", "leader:Laporan siap"];
  const idx = order.map((s) => rec.indexOf(s));
  check("Mode Demo: urutan Leader → Riset → serah terima → Penulis → laporan", idx.every((v, i) => v >= 0 && (i === 0 || v > idx[i - 1])), idx.join(","));
  const demoLog = await page.getByTestId("office-log").innerText();
  check("Mode Demo: log menunjukkan serah terima Riset → Penulis", demoLog.includes("meneruskan hasil Riset → Penulis"));
  await page.screenshot({ path: path.join(SHOTS, "kantor-5-demo-laporan.png") });

  await tapActor(page, "__leader__");
  let card = await page.getByTestId("office-card").innerText();
  check("Ketuk avatar Leader di kanvas membuka laporan", card.includes("Laporan [Mode Demo]") && card.includes("Rekomendasi"));
  await page.screenshot({ path: path.join(SHOTS, "kantor-6-ketuk-leader.png") });
  await page.getByTestId("office-card").getByRole("button", { name: "Tutup" }).click();
  await tapActor(page, "riset");
  card = await page.getByTestId("office-card").innerText();
  check("Ketuk avatar Riset membuka hasil Riset", card.includes("Riset — temuan"));
  await page.getByTestId("office-card").getByRole("button", { name: "Tutup" }).click();
  const pairs = async () =>
    page.$$eval('[data-testid="agent-msg"]', (els) => els.map((e) => [e.getAttribute("data-from"), e.getAttribute("data-to")]));
  let p = await pairs();
  check(
    "Klik avatar Riset memfilter pesan dari/ke Riset",
    p.length === 2 && p.every(([f, t]) => f === "riset" || t === "riset") && (await page.getByTestId("chat-filter").innerText()).includes("Riset"),
  );
  await tapActor(page, "penulis");
  await page.getByTestId("office-card").getByRole("button", { name: "Tutup" }).click();
  p = await pairs();
  check("Klik avatar Penulis memfilter pesan dari/ke Penulis", p.length === 2 && p.every(([f, t]) => f === "penulis" || t === "penulis"));
  await page.screenshot({ path: path.join(SHOTS, "kantor-6b-filter-penulis.png") });
  await page.getByTestId("chat-filter-clear").click();
  check("Filter bisa dihapus", (await page.getByTestId("agent-msg").count()) === 7);

  // Chat Leader & Aktivitas Agen tetap tersedia.
  await page.getByTestId("office-open-activity").click();
  await page.getByTestId("activity-panel").waitFor();
  check("Panel Aktivitas Agen tetap bisa dibuka dari kantor", (await page.getByTestId("handoff").count()) === 1);
  await page.keyboard.press("Escape");
  await page.getByTestId("office-open-chat").click();
  await page.getByTestId("thread").waitFor();
  check("Chat Leader tetap bisa dibuka dari kantor", (await page.getByTestId("thread").innerText()).includes("Laporan siap"));
  await page.getByTestId("task-open-office").click();

  // E. Reload: status terkini langsung tampil, tanpa pekerjaan baru.
  const demoWs = (await getJson("/api/workspaces")).find((w) => w.name.startsWith("Mode Demo"));
  const demoBefore = await workCount(demoWs.id);
  await page.reload();
  await waitState(page, "leader", "Laporan siap", 8000);
  await page.waitForTimeout(2500);
  const demoAfter = await workCount(demoWs.id);
  check(
    "Setelah reload: laporan & status agen langsung tampil, tidak ada pekerjaan baru",
    (await page.getByTestId("actor-riset").getAttribute("data-state")) === "Selesai" &&
      demoBefore.tasks === demoAfter.tasks &&
      demoBefore.events === demoAfter.events,
  );
  check("Tidak ada galat JavaScript di halaman (desktop)", pageErrors.length === 0, pageErrors.join(" | "));

  // F. HP: jalankan Mode Demo, lihat animasi, ketuk Leader dengan sentuhan.
  const phone = await browser.newContext({ ...devices["Pixel 7"] });
  const m = await phone.newPage();
  const mErrors = [];
  m.on("pageerror", (e) => mErrors.push(e.message));
  await m.goto(`${BASE}/?ruang=${demoWs.id}&tampilan=kantor`);
  await m.locator('[data-testid="office-canvas"] canvas').waitFor();
  await waitState(m, "leader", "Laporan siap", 10000);
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  const canvasBox = await m.getByTestId("office-canvas").boundingBox();
  check("HP: kantor tampil tanpa scroll horizontal", !overflow && canvasBox.height > 280 && canvasBox.width > 350, JSON.stringify(canvasBox));
  await m.getByTestId("run-office-demo").tap();
  await startRecorder(m);
  await waitState(m, "riset", "Mengetik", 60000);
  await m.screenshot({ path: path.join(SHOTS, "kantor-7-hp-animasi.png") });
  await waitState(m, "leader", "Laporan siap", 90000);
  const mrec = await states(m);
  check("HP: animasi Mode Demo lengkap sampai laporan", mrec.includes("penulis:Mengetik") && mrec.includes("riset:Menyerahkan hasil"));
  await m.waitForTimeout(600);
  await tapActor(m, "__leader__", { touch: true });
  const mcard = await m.getByTestId("office-card").innerText();
  check("HP: ketuk Leader membuka laporan", mcard.includes("Laporan [Mode Demo]"));
  await m.screenshot({ path: path.join(SHOTS, "kantor-8-hp-laporan.png") });
  await m.getByTestId("office-card").getByRole("button", { name: "Tutup" }).tap();
  const hiddenBefore = !(await m.getByTestId("agent-chat").isVisible());
  await m.getByTestId("open-agent-chat").tap();
  await m.getByTestId("agent-chat").waitFor({ state: "visible" });
  const mCount = await m.getByTestId("agent-msg").count();
  check("HP: panel Percakapan Agen dibuka dari tombolnya", hiddenBefore && mCount === 7 && (await m.getByTestId("msg-demo").count()) === 7, `pesan=${mCount}`);
  await m.locator('[data-testid="agent-msg"][data-kind="bahan"]').getByTestId("msg-toggle").tap();
  await m.screenshot({ path: path.join(SHOTS, "kantor-9-hp-percakapan.png") });
  check(
    "HP: lembar percakapan tanpa scroll horizontal",
    !(await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)),
  );
  check("Tidak ada galat JavaScript di halaman (HP)", mErrors.length === 0, mErrors.join(" | "));

  console.log(`\nSemua ${results.length} pemeriksaan Kantor Virtual lolos dalam ${((Date.now() - t0) / 1000).toFixed(1)} detik.`);
} catch (err) {
  console.error(err);
  console.error("\n--- log server ---\n", serverLog.slice(-3000));
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill();
}
