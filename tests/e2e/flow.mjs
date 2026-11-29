// Uji alur lengkap lewat UI di mode DEMO (tanpa API key).
// Menjalankan `next start` dengan database baru, lalu mengendalikan browser dengan Playwright.
//   npm run build && npm run test:e2e
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const PORT = Number(process.env.E2E_PORT ?? 3123);
const BASE = `http://localhost:${PORT}`;
const ROOT = process.cwd();
const DB = path.join(ROOT, "data", "e2e.db");
const SHOTS = path.join(ROOT, "test-results");
fs.mkdirSync(SHOTS, { recursive: true });
for (const f of [DB, `${DB}-wal`, `${DB}-shm`]) fs.rmSync(f, { force: true });

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "✔" : "✘"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) throw new Error(`Gagal: ${name} ${detail}`);
}

const env = { ...process.env, DATABASE_PATH: DB, DEMO_DELAY_MS: "250", PORT: String(PORT) };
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

async function createWorkspace(page, tplTestId, name) {
  await page.getByTestId("add-workspace").click();
  await page.getByTestId(tplTestId).click();
  await page.getByTestId("ws-name-input").fill(name);
  await page.getByTestId("ws-create").click();
  await page.getByTestId("ws-title").filter({ hasText: name }).waitFor();
}

async function addMaterial(page, title, content) {
  await page.getByTestId("open-materials").click();
  await page.getByTestId("material-title").fill(title);
  await page.getByTestId("material-content").fill(content);
  await page.getByTestId("material-add").click();
  await page.getByTestId("material-list").getByText(title).waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".modal-wrap").waitFor({ state: "detached" });
}

async function giveTask(page, brief, expected = ["Selesai"]) {
  await page.getByTestId("new-task").click();
  await page.getByTestId("brief-input").fill(brief);
  await page.getByTestId("brief-send").click();
  await page.getByTestId("task-title").waitFor();
  await page.waitForFunction(
    (labels) => {
      const el = document.querySelector('[data-testid="task-status"]');
      return el && labels.some((l) => el.textContent?.includes(l));
    },
    expected,
    { timeout: 30000 },
  );
  const url = new URL(page.url());
  return url.searchParams.get("tugas");
}

const t0 = Date.now();
let browser;
try {
  const status = await waitForServer();
  check("Server berjalan dalam mode demo tanpa API key", status.mode === "demo", `mode=${status.mode}`);

  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
  await page.goto(BASE);

  // 1. Tiga ruang dari template + bahan dan chat REXLOX berisi penanda unik.
  await createWorkspace(page, "tpl-makefun", "Make.fun");
  await createWorkspace(page, "tpl-rexlox", "REXLOX YouTube");
  await addMaterial(page, "Naskah rahasia EP016", "PENANDA-BAHAN-REXLOX-7731: ibu ikut main Roblox dan menang lomba obby.");
  const rexTask = await giveTask(page, "CHAT-REXLOX-4419 tulis naskah episode baru tentang ibu yang ikut main Roblox.");
  check("Tugas REXLOX selesai", !!rexTask);
  await createWorkspace(page, "tpl-clipper", "Clipper");

  // 2. Ruang keempat dari dashboard, tanpa menyentuh kode.
  await createWorkspace(page, "tpl-kosong", "Riwayat Pencarian");
  const list = await getJson("/api/workspaces");
  check(
    "Ruang keempat “Riwayat Pencarian” dibuat dari dashboard",
    list.length === 4 && list[3].name === "Riwayat Pencarian",
    list.map((w) => w.name).join(", "),
  );
  const cari = list[3];
  await addMaterial(page, "Ekspor riwayat November", "resep rendang padang\ncara servis kipas angin\nharga tiket kereta Bandung\nresep sambal matah");

  // 3. Tugas sederhana, satu agen.
  const t1 = await giveTask(page, "Rangkum tema utama dari riwayat pencarian saya bulan ini.");
  await page.getByTestId("final-result").waitFor();
  const d1 = await getJson(`/api/tasks/${t1}`);
  const leaderMsgs = d1.messages.filter((m) => m.sender === "leader");
  check("Leader membalas di chat", leaderMsgs.length === 1, leaderMsgs[0]?.content.slice(0, 80));
  check("Hasil akhir tersimpan", !!d1.finalResult && d1.status === "selesai");
  check("Tugas sederhana memakai satu agen", d1.runs[0].steps.length === 1, d1.runs[0].steps.map((s) => s.agentName).join(" → "));
  check("Eksekusi diberi label demo", d1.runs[0].mode === "demo" && d1.finalResult.includes("[DEMO]"));
  await page.screenshot({ path: path.join(SHOTS, "1-tugas-sederhana.png") });

  // 4. Isolasi: chat & bahan REXLOX tidak ikut ke Riwayat Pencarian.
  const prompts = d1.runs.flatMap((r) => r.steps.map((s) => s.inputPrompt ?? "")).join("\n");
  const src = d1.runs[0].contextSources;
  check(
    "Konteks Leader hanya dari ruang Riwayat Pencarian",
    src.workspaceId === cari.id && src.materials.length === 1 && src.materials[0].title === "Ekspor riwayat November",
    JSON.stringify(src.materials.map((m) => m.title)),
  );
  check(
    "Bahan & chat REXLOX tidak masuk ke input agen",
    !/PENANDA-BAHAN-REXLOX-7731|CHAT-REXLOX-4419|Naskah rahasia EP016/.test(prompts) && prompts.includes("resep rendang padang"),
  );
  await page.getByTestId("open-activity").click();
  const ctxText = await page.getByTestId("run-context").first().innerText();
  check("Panel Aktivitas Agen menampilkan sumber konteks", ctxText.includes("ruang Riwayat Pencarian") && !ctxText.includes("REXLOX"), ctxText);
  await page.screenshot({ path: path.join(SHOTS, "2-aktivitas-agen.png") });
  await page.keyboard.press("Escape");

  // 5. Reload: ruang dan riwayat tetap ada.
  await page.reload();
  await page.getByTestId("task-title").waitFor();
  const sidebar = await page.locator(".ws-list").first().innerText();
  const thread = await page.getByTestId("thread").innerText();
  check("Setelah reload ruang tetap ada", ["Make.fun", "REXLOX YouTube", "Clipper", "Riwayat Pencarian"].every((n) => sidebar.includes(n)));
  check(
    "Setelah reload tugas, chat, dan hasil tetap tampil",
    new URL(page.url()).searchParams.get("tugas") === t1 &&
      thread.includes("Rangkum tema utama") &&
      (await page.getByTestId("final-result").isVisible()),
  );

  // 6. Hasil diteruskan ke reviewer.
  const t2 = await giveTask(page, "Tulis ringkasan riwayat pencarian minggu ini lalu minta reviewer memeriksanya.");
  const d2 = await getJson(`/api/tasks/${t2}`);
  const [s1, s2] = d2.runs[0].steps;
  check("Leader memakai dua agen", d2.runs[0].steps.length === 2, d2.runs[0].steps.map((s) => s.agentName).join(" → "));
  check("Langkah 2 adalah reviewer yang menerima hasil langkah 1", s2.agentRole === "reviewer" && s2.receivesFrom === 1);
  check("Hasil langkah 1 benar-benar diteruskan ke input reviewer", s2.inputPrompt.includes(s1.output));
  await page.getByTestId("open-activity").click();
  check("Panel menampilkan penerusan hasil", (await page.getByTestId("handoff").count()) === 1);
  await page.screenshot({ path: path.join(SHOTS, "3-reviewer.png") });
  await page.keyboard.press("Escape");

  // 7. Tahap gagal → coba ulang dari tahap itu.
  const t3 = await giveTask(page, "Tulis daftar kata kunci populer lalu minta reviewer memeriksanya #uji-gagal", ["Gagal"]);
  await page.getByTestId("open-activity").click();
  await page.getByTestId("retry-step-2").click();
  await page.waitForFunction(() => document.querySelector('[data-testid="task-status"]')?.textContent?.includes("Selesai"), null, {
    timeout: 30000,
  });
  const d3 = await getJson(`/api/tasks/${t3}`);
  check(
    "Coba ulang dari langkah 2 berhasil tanpa mengulang langkah 1",
    d3.status === "selesai" && d3.runs.length === 1 && d3.runs[0].steps[0].attempt === 1 && d3.runs[0].steps[1].attempt === 2,
  );
  await page.keyboard.press("Escape");

  // 8. Brief terlalu singkat → Leader meminta info tambahan.
  const t4 = await giveTask(page, "halo", ["Butuh info"]);
  const d4 = await getJson(`/api/tasks/${t4}`);
  check("Leader meminta informasi tambahan saat brief kurang", d4.status === "butuh_info" && d4.runs[0].steps.length === 0);

  // 9. Edit & arsip dari dashboard.
  await page.locator(".ws-item", { hasText: "Clipper" }).click();
  await page.getByTestId("more-menu").click();
  await page.getByTestId("ws-settings").click();
  await page.locator("#s-name").fill("Clipper Podcast");
  await page.locator("#s-purpose").fill("Klip pendek dari podcast mingguan");
  await page.getByTestId("save-general").click();
  await page.getByTestId("ws-title").filter({ hasText: "Clipper Podcast" }).waitFor();
  await page.getByTestId("archive-toggle").click();
  await page.waitForTimeout(300);
  const after = await getJson("/api/workspaces");
  const clip = after.find((w) => w.name === "Clipper Podcast");
  check("Ganti nama, ubah tujuan, dan arsipkan ruang dari dashboard", !!clip?.archivedAt && clip.purpose.includes("podcast"));

  // 10. Tampilan ponsel.
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await mobile.goto(`${BASE}/?ruang=${cari.id}&tugas=${t2}`);
  // Di HP, hasil akhir tampil sebagai pesan laporan Leader di Chat.
  await mobile.locator('[data-testid="mmsg"][data-kind="laporan"]').waitFor();
  await mobile.screenshot({ path: path.join(SHOTS, "4-ponsel.png") });
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check("Tampilan ponsel tanpa scroll horizontal", !overflow);

  console.log(`\nSemua ${results.length} pemeriksaan lolos dalam ${((Date.now() - t0) / 1000).toFixed(1)} detik.`);
} catch (err) {
  console.error(err);
  console.error("\n--- log server ---\n", serverLog.slice(-3000));
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill();
}
