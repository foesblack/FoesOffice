// Uji tampilan HP (360 & 390 px), tema terang/gelap, keyboard, reload, dan desktop — tanpa API key.
//   npm run build && npm run test:e2e:hp
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import zlib from "node:zlib";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const PORT = Number(process.env.E2E_PORT ?? 3125);
const BASE = `http://localhost:${PORT}`;
const ROOT = process.cwd();
const DB = path.join(ROOT, "data", "e2e-hp.db");
const SHOTS = path.join(ROOT, "test-results");
fs.mkdirSync(SHOTS, { recursive: true });
for (const f of [DB, `${DB}-wal`, `${DB}-shm`]) fs.rmSync(f, { force: true });

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "✔" : "✘"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) throw new Error(`Gagal: ${name} ${detail}`);
}

const env = { ...process.env, DATABASE_PATH: DB, DEMO_DELAY_MS: "1200", DEMO_SCENARIO_DELAY_MS: "1000" };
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
const param = (page, k) => new URL(page.url()).searchParams.get(k);

const phone = (browser, width, colorScheme) =>
  browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme });

async function setTheme(page, value) {
  await page.getByTestId("more-menu").click();
  await page.getByTestId(`tema-${value}`).click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400); // transisi warna latar 0,2 detik
}
const themeOf = (page) => page.evaluate(() => ({ theme: document.documentElement.dataset.theme, pref: document.documentElement.dataset.tema, bg: getComputedStyle(document.body).backgroundColor }));
const msgPairs = (page) => page.$$eval('[data-testid="mmsg"]', (els) => els.map((e) => `${e.dataset.from}>${e.dataset.to}:${e.dataset.kind}`));
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const box = async (loc) => loc.boundingBox();

// Membaca warna piksel pertama dari PNG (screenshot Playwright), tanpa pustaka tambahan.
function pngFirstPixel(buf) {
  let off = 8;
  let width = 0;
  let colorType = 6;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      colorType = data[9];
    } else if (type === "IDAT") idat.push(data);
    off += 12 + len;
  }
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const filter = raw[0];
  const px = raw.subarray(1, 1 + bpp);
  // Piksel pertama baris pertama: Sub/Up/Avg/Paeth tanpa tetangga → nilai mentah (Avg membagi dua 0).
  if (filter !== 0 && filter !== 1 && filter !== 2 && filter !== 4 && filter !== 3) throw new Error("filter PNG tak dikenal");
  void width;
  return [px[0], px[1], px[2]];
}

async function cornerBrightness(page) {
  const b = await page.getByTestId("office-canvas").boundingBox();
  const shot = await page.screenshot({ clip: { x: b.x + 4, y: b.y + b.height - 6, width: 2, height: 2 } });
  const [r, g, bl] = pngFirstPixel(shot);
  return r + g + bl;
}

const t0 = Date.now();
let browser;
try {
  const st = await waitForServer();
  check("Server berjalan tanpa API key (mode demo)", st.mode === "demo");
  browser = await chromium.launch();

  // ===== 390 px, terang: buat ruang, jalankan demo dari HP, pindah Chat ↔ Kantor =====
  const ctx = await phone(browser, 390, "light");
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE);
  await page.getByTestId("tab-ruang").waitFor();
  check("HP: navigasi bawah 4 tab (Ruang, Chat, Kantor, Tugas)", (await page.locator(".mnav button").allInnerTexts()).map((t) => t.trim()).join(",") === "Ruang,Chat,Kantor,Tugas");
  check("HP: tema awal mengikuti sistem (terang)", (await themeOf(page)).pref === "sistem" && (await themeOf(page)).theme === "light");

  await page.getByTestId("tab-ruang").tap();
  await page.getByTestId("add-workspace").tap();
  await page.getByTestId("tpl-rexlox").tap();
  await page.getByTestId("ws-create").tap();
  await page.getByTestId("ws-title").filter({ hasText: "REXLOX YouTube" }).waitFor();
  check("Membuka ruang mengarahkan ke Chat", (await page.getByTestId("tab-chat").getAttribute("aria-current")) === "page");
  check("Header: nama ruang, avatar Leader, status koneksi, menu", (await page.getByTestId("conn").innerText()).includes("Terhubung") && (await page.locator(".mhead .avatar").count()) === 1 && (await page.getByTestId("more-menu").isVisible()));

  await page.getByTestId("tab-kantor").tap();
  await page.locator('[data-testid="office-canvas"] canvas').waitFor();
  await page.getByTestId("run-office-demo").tap();
  await page.getByTestId("ws-title").filter({ hasText: "Mode Demo" }).waitFor();
  await page.getByTestId("actor-riset").waitFor();
  const demoTask = param(page, "tugas");
  check("Demo dari HP: tetap di Kantor dengan tugas demo aktif", !!demoTask && param(page, "tampilan") === "kantor");
  await page.waitForSelector('[data-testid="actor-riset"][data-state="Mengetik"]', { timeout: 60000 });
  await page.screenshot({ path: path.join(SHOTS, "hp-390-terang-kantor.png") });
  const lightPx = await cornerBrightness(page);
  check("Kantor Virtual terang (piksel latar dari screenshot)", lightPx > 600, `R+G+B=${lightPx}`);

  await page.getByTestId("tab-chat").tap();
  await page.locator('[data-testid="mmsg"][data-from="riset"][data-kind="hasil"]').waitFor({ timeout: 30000 });
  const instr = page.locator('[data-testid="mmsg"][data-from="leader"][data-to="riset"][data-kind="instruksi"]');
  const hasil = page.locator('[data-testid="mmsg"][data-from="riset"][data-to="leader"][data-kind="hasil"]');
  const detail = await getJson(`/api/tasks/${demoTask}`);
  const risetStep = detail.runs[0].steps[0];
  check(
    "Chat menampilkan instruksi Leader → Riset dan hasil Riset → Leader dari backend",
    (await instr.innerText()).includes(risetStep.instruction) && (await hasil.innerText()).includes("Riset — temuan"),
  );
  check("Chat tetap pada tugas demo yang sama", param(page, "tugas") === demoTask && (await page.getByTestId("mchat-task").innerText()).includes("[Mode Demo]"));
  await page.locator('[data-testid="mmsg"][data-kind="laporan"]').waitFor({ timeout: 60000 });
  const n = await page.getByTestId("mmsg").count();
  check("Semua pesan simulasi berlabel Demo", (await page.getByTestId("mmsg-demo").count()) === n, `${n} pesan`);
  const head = await instr.locator(".mcard-head").innerText();
  check("Kartu memuat avatar, pengirim → penerima, waktu WIB", (await instr.locator(".avatar").count()) === 1 && /Leader\s*→\s*Riset/.test(head) && /WIB/.test(head), head.replace(/\n/g, " "));
  await page.screenshot({ path: path.join(SHOTS, "hp-390-terang-chat.png") });

  await page.getByTestId("tab-kantor").tap();
  await page.locator('[data-testid="office-canvas"] canvas').waitFor();
  await page.locator(".bar .sub").filter({ hasText: "mengikuti" }).waitFor({ timeout: 10000 });
  const officeSub = await page.locator(".bar .sub").first().innerText();
  await page.getByTestId("tab-chat").tap();
  await page.getByTestId("mmsg").first().waitFor();
  check(
    "Pindah Kantor → Chat tidak kehilangan ruang & tugas aktif",
    officeSub.includes("[Mode Demo]") && param(page, "tugas") === demoTask && (await page.getByTestId("mchat-task").innerText()).includes("[Mode Demo]"),
    `${officeSub} | ${param(page, "tugas") === demoTask}`,
  );

  // Filter
  await page.getByTestId("mchat-filter").selectOption("saya");
  let pairs = await msgPairs(page);
  const ul = (id) => id === "user" || id === "leader";
  check("Filter “Saya & Leader”", pairs.length > 0 && pairs.every((p) => { const [a, b] = p.split(":")[0].split(">"); return ul(a) && ul(b); }), pairs.join(" | "));
  await page.getByTestId("mchat-filter").selectOption("antaragen");
  pairs = await msgPairs(page);
  check("Filter “Antaragen”", pairs.length >= 4 && pairs.every((p) => { const [a, b] = p.split(":")[0].split(">"); return !(ul(a) && ul(b)); }) && pairs.includes("leader>penulis:bahan"), pairs.join(" | "));
  await page.getByTestId("mchat-filter").selectOption("semua");

  // Keyboard terbuka: area tata letak mengecil (interactive-widget=resizes-content).
  const input = page.getByTestId("mchat-input");
  await input.tap();
  await page.setViewportSize({ width: 390, height: 470 });
  await page.waitForTimeout(400);
  const ib = await box(input);
  const sb = await box(page.getByTestId("mchat-send"));
  check(
    "Keyboard terbuka: kolom pesan & Kirim tetap terlihat, navigasi disembunyikan",
    ib.y >= 0 && ib.y + ib.height <= 470 && sb.y + sb.height <= 470 && sb.x + sb.width <= 390 && !(await page.locator(".mnav").isVisible()),
    `input y=${Math.round(ib.y)} kirim bawah=${Math.round(sb.y + sb.height)}`,
  );
  await page.screenshot({ path: path.join(SHOTS, "hp-390-keyboard.png") });

  // Kirim lanjutan ke Leader, lalu baca pesan lama → tombol “Pesan baru”.
  await input.fill("Tambahkan satu rekomendasi tentang thumbnail, lalu minta reviewer memeriksanya.");
  await page.evaluate(() => (window.__noReload = true));
  await page.keyboard.press("Enter");
  await page.locator('[data-testid="mmsg"][data-kind="brief"]').nth(1).waitFor({ timeout: 10000 });
  check("Kolom tulis mengirim ke Leader", (await page.locator('[data-testid="mmsg"][data-kind="brief"]').nth(1).getAttribute("data-to")) === "leader");
  await input.blur();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  check("Keyboard tertutup: navigasi kembali", await page.locator(".mnav").isVisible());
  const list = page.getByTestId("mchat-list");
  await list.evaluate((el) => el.scrollTo({ top: 0 }));
  await page.waitForTimeout(200);
  await page.getByTestId("new-messages").waitFor({ timeout: 20000 });
  const top = await list.evaluate((el) => el.scrollTop);
  check("Membaca pesan lama: muncul tombol “Pesan baru”, posisi baca tidak melompat", top < 40, `scrollTop=${top}`);
  await page.getByTestId("new-messages").tap();
  await page.waitForTimeout(700);
  const gap = await list.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  check("Tombol “Pesan baru” membawa ke pesan terbaru", gap < 60 && !(await page.getByTestId("new-messages").isVisible()), `jarak=${Math.round(gap)}`);
  await page.waitForSelector('[data-testid="mmsg"][data-kind="laporan"] >> nth=1', { timeout: 60000 });
  check("Pesan baru muncul tanpa refresh", await page.evaluate(() => window.__noReload === true));

  // Pesan terakhir tidak tertutup navigasi.
  await list.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await page.waitForTimeout(300);
  const last = await box(page.getByTestId("mmsg").last());
  const compose = await box(page.locator(".mchat-compose"));
  const nav = await box(page.locator(".mnav"));
  check("Pesan terakhir tidak tertutup kolom tulis/navigasi", last.y + last.height <= compose.y + 1 && compose.y + compose.height <= nav.y + 1);

  // Reload: tab, ruang, tugas, dan riwayat tetap.
  await page.reload();
  await page.getByTestId("mmsg").first().waitFor();
  check(
    "Setelah reload: tetap di Chat dengan tugas yang sama",
    (await page.getByTestId("tab-chat").getAttribute("aria-current")) === "page" && param(page, "tugas") === demoTask && (await page.getByTestId("mmsg").count()) >= n,
  );

  // ===== Tema =====
  await setTheme(page, "gelap");
  let th = await themeOf(page);
  check("Pilih Gelap: tema gelap diterapkan", th.theme === "dark" && th.pref === "gelap" && th.bg === "rgb(28, 27, 25)", th.bg);
  await page.reload();
  await page.getByTestId("mmsg").first().waitFor();
  th = await themeOf(page);
  check("Preferensi Gelap tersimpan setelah reload", th.theme === "dark" && th.pref === "gelap");
  await page.screenshot({ path: path.join(SHOTS, "hp-390-gelap-chat.png") });
  await page.getByTestId("tab-kantor").tap();
  await page.locator('[data-testid="office-canvas"] canvas').waitFor();
  await page.waitForTimeout(1500);
  const darkPx = await cornerBrightness(page);
  check("Kantor Virtual ikut gelap (piksel latar dari screenshot)", darkPx < 150, `R+G+B=${darkPx}`);
  await page.screenshot({ path: path.join(SHOTS, "hp-390-gelap-kantor.png") });
  await page.getByTestId("more-menu").tap();
  await page.getByTestId("ws-settings").tap();
  await page.getByTestId("settings-modal").waitFor();
  const modalBg = await page.getByTestId("settings-modal").evaluate((el) => getComputedStyle(el).backgroundColor);
  const fieldBg = await page.locator("#s-name").evaluate((el) => getComputedStyle(el).backgroundColor);
  check("Pop-up & formulir ikut gelap", modalBg === "rgb(28, 27, 25)" && fieldBg === "rgb(35, 33, 30)", `${modalBg} / ${fieldBg}`);
  await page.screenshot({ path: path.join(SHOTS, "hp-390-gelap-popup.png") });
  await page.keyboard.press("Escape");

  await setTheme(page, "sistem");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(400);
  const sysDark = (await themeOf(page)).theme;
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForTimeout(400);
  th = await themeOf(page);
  check("Ikuti sistem: berubah mengikuti tema perangkat", sysDark === "dark" && th.theme === "light" && th.pref === "sistem");
  await setTheme(page, "terang");
  check("Pilih Terang", (await themeOf(page)).theme === "light");
  check("Tidak ada galat JavaScript (HP 390)", errors.length === 0, errors.join(" | "));
  const demoWs = param(page, "ruang");
  await ctx.close();

  // ===== 360 & 390 px dalam terang dan gelap =====
  for (const width of [360, 390]) {
    for (const scheme of ["light", "dark"]) {
      const c = await phone(browser, width, scheme);
      const p = await c.newPage();
      const errs = [];
      p.on("pageerror", (e) => errs.push(e.message));
      await p.goto(`${BASE}/?ruang=${demoWs}&tugas=${demoTask}`);
      await p.getByTestId("mmsg").first().waitFor();
      const t = await themeOf(p);
      const tabs = await p.locator(".mnav button").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right));
      const sendBox = await box(p.getByTestId("mchat-send"));
      const selectText = await p.getByTestId("mchat-filter").evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
      await p.getByTestId("mchat-list").evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
      await p.waitForTimeout(200);
      const lastB = await box(p.getByTestId("mmsg").last());
      const navB = await box(p.locator(".mnav"));
      check(
        `${width} px ${scheme === "dark" ? "gelap" : "terang"}: tanpa scroll samping, tab & Kirim utuh, pesan terakhir terlihat`,
        t.theme === scheme && (await noOverflow(p)) && Math.max(...tabs) <= width && sendBox.x + sendBox.width <= width && selectText && lastB.y + lastB.height <= navB.y && errs.length === 0,
        errs.join(" | "),
      );
      await p.screenshot({ path: path.join(SHOTS, `hp-${width}-${scheme === "dark" ? "gelap" : "terang"}.png`) });
      await c.close();
    }
  }

  // ===== Desktop =====
  const d = await browser.newPage({ viewport: { width: 1360, height: 860 } });
  const dErr = [];
  d.on("pageerror", (e) => dErr.push(e.message));
  await d.goto(`${BASE}/?ruang=${demoWs}&tugas=${demoTask}`);
  await d.getByTestId("thread").waitFor();
  check("Desktop: tata letak 3 kolom tetap", (await d.locator(".sidebar").isVisible()) && (await d.getByTestId("task-list").isVisible()) && !(await d.locator(".mnav").count()));
  await setTheme(d, "gelap");
  check("Desktop: tema gelap dari menu tiga titik", (await themeOf(d)).theme === "dark");
  await d.screenshot({ path: path.join(SHOTS, "desktop-gelap-chat.png") });
  await d.getByTestId("view-office").click();
  await d.locator('[data-testid="office-canvas"] canvas').waitFor();
  await d.waitForTimeout(1500);
  await d.screenshot({ path: path.join(SHOTS, "desktop-gelap-kantor.png") });
  await setTheme(d, "terang");
  await d.waitForTimeout(800);
  await d.screenshot({ path: path.join(SHOTS, "desktop-terang-kantor.png") });
  check("Desktop: tidak ada galat JavaScript", dErr.length === 0, dErr.join(" | "));

  console.log(`\nSemua ${results.length} pemeriksaan HP & tema lolos dalam ${((Date.now() - t0) / 1000).toFixed(1)} detik.`);
} catch (err) {
  console.error(err);
  console.error("\n--- log server ---\n", serverLog.slice(-3000));
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill();
}
