import type { RawPlan, RawSummary } from "../plan";
import type { WorkspaceContext } from "../prompts";
import { MAX_AGENT_STEPS, type AgentRole } from "../types";
import type { LeaderProvider } from "./types";

/**
 * Mode DEMO: tanpa API key. Alur orkestrasi (rencana → validasi → langkah berurutan →
 * penerusan hasil → ringkasan) berjalan sungguhan di backend, tetapi isi teks dibuat
 * secara deterministik dan selalu diberi label [DEMO].
 *
 * Kait uji: jika pesan pengguna mengandung "#uji-gagal", langkah terakhir gagal pada
 * percobaan pertama sehingga fitur "coba ulang dari tahap ini" bisa diuji.
 */
const DELAY = Number(process.env.DEMO_DELAY_MS ?? 700);
// Skenario Kantor dibuat lebih lambat agar animasi tiap tahap mudah diikuti.
const SCENARIO_DELAY = Number(process.env.DEMO_SCENARIO_DELAY_MS ?? 2400);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const REVIEW_WORDS = /\b(review|reviewer|periksa|memeriksa|diperiksa|cek|tinjau|koreksi)\b/i;

function lastUserMessage(ctx: WorkspaceContext): string {
  for (let i = ctx.conversation.length - 1; i >= 0; i--) {
    if (ctx.conversation[i].sender === "user") return ctx.conversation[i].content;
  }
  return "";
}

const words = (t: string) =>
  t
    .toLowerCase()
    .split(/[^a-z0-9à-ÿ]+/i)
    .filter((w) => w.length >= 4);

function isReviewer(a: AgentRole) {
  return /review/i.test(a.roleKey) || /review/i.test(a.name);
}

function pickWorkers(text: string, workers: AgentRole[]): AgentRole[] {
  const lower = text.toLowerCase();
  // Agen yang disebut namanya di brief, urut sesuai kemunculan.
  const mentioned = workers
    .map((a) => {
      const candidates = [a.name.toLowerCase(), a.roleKey.replace(/_/g, " "), ...words(a.name)];
      const idx = Math.min(...candidates.map((c) => (lower.includes(c) ? lower.indexOf(c) : Infinity)));
      return { a, idx };
    })
    .filter((x) => Number.isFinite(x.idx))
    .sort((x, y) => x.idx - y.idx)
    .map((x) => x.a);
  if (mentioned.length > 0) return mentioned.slice(0, MAX_AGENT_STEPS - 1);

  const msgWords = new Set(words(text));
  let best = workers[0];
  let bestScore = -1;
  for (const a of workers) {
    const score = words(`${a.name} ${a.description} ${a.roleKey.replace(/_/g, " ")}`).filter((w) =>
      [...msgWords].some((m) => m.startsWith(w.slice(0, 5)) || w.startsWith(m.slice(0, 5))),
    ).length;
    if (score > bestScore) {
      best = a;
      bestScore = score;
    }
  }
  return best ? [best] : [];
}

const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n).trimEnd()}…` : t);

function kantorScenario(): LeaderProvider {
  return {
    mode: "demo",
    async plan() {
      await sleep(SCENARIO_DELAY);
      return {
        ringkasan_brief: "[DEMO] Pengguna meminta laporan singkat tren video pendek. Riset mengumpulkan temuan, Penulis menyusun laporan.",
        perlu_info: false,
        pertanyaan: "",
        langkah: [
          { peran: "riset", instruksi: "Kumpulkan 3 temuan utama tentang tren video pendek dari bahan ruang.", terima_hasil_dari: null },
          { peran: "penulis", instruksi: "Susun laporan singkat dari temuan Riset yang saya teruskan.", terima_hasil_dari: 1 },
        ],
      };
    },
    async runAgent(call) {
      await sleep(SCENARIO_DELAY);
      if (call.agent.roleKey === "riset") {
        return [
          "**[DEMO] Riset — temuan**",
          `Sumber: ${call.ctx.materials.map((m) => `“${m.title}”`).join(", ") || "tidak ada bahan"}`,
          "1. Video 30–50 detik dengan hook di 2 detik pertama paling sering ditonton sampai habis.",
          "2. Teks di layar membantu penonton yang menonton tanpa suara.",
          "3. Seri berlanjut (bagian 1, 2, 3) menaikkan kunjungan ulang.",
          "Catatan: data contoh untuk Mode Demo, bukan riset nyata.",
        ].join("\n");
      }
      return [
        "**[DEMO] Penulis — draf laporan**",
        call.forwarded
          ? `Disusun dari hasil langkah ${call.forwarded.position} (${call.forwarded.agentName}) yang diteruskan Leader.`
          : "Tanpa masukan dari agen lain.",
        "## Ringkasan",
        "Video pendek yang berhasil minggu ini cepat menarik perhatian, mudah dipahami tanpa suara, dan mengajak penonton kembali.",
        "## Rekomendasi",
        "- Taruh hook di 2 detik pertama.",
        "- Tambahkan teks di layar untuk setiap dialog penting.",
        "- Rencanakan konten sebagai seri 3 bagian.",
      ].join("\n");
    },
    async summarize(_ctx, _s, _p, results) {
      await sleep(SCENARIO_DELAY);
      const writer = results.find((r) => r.agentRole === "penulis");
      return {
        pesan: `[DEMO] Laporan siap. Alur: ${results.map((r) => r.agentName).join(" → ")} → Leader.`,
        hasil_akhir: `## Laporan [Mode Demo]\n\n${writer?.output ?? ""}`,
        masalah_terbuka: ["Skenario Mode Demo: isi simulasi, bukan hasil AI."],
        perlu_info: false,
        pertanyaan: "",
      };
    },
  };
}

export function createDemoProvider(opts: { scenario?: string | null } = {}): LeaderProvider {
  if (opts.scenario === "kantor") return kantorScenario();
  return {
    mode: "demo",

    async plan(ctx) {
      await sleep(DELAY);
      const text = lastUserMessage(ctx).trim();
      if (text.replace(/#uji-gagal/g, "").trim().length < 12) {
        return {
          ringkasan_brief: `[DEMO] Brief terlalu singkat: "${text}".`,
          perlu_info: true,
          pertanyaan: "[DEMO] Brief-nya masih terlalu singkat. Apa hasil yang Anda harapkan, untuk siapa, dan dalam format apa?",
          langkah: [],
        } satisfies RawPlan;
      }
      const reviewer = ctx.agents.find(isReviewer);
      const workers = ctx.agents.filter((a) => a !== reviewer);
      const chosen = pickWorkers(text, workers.length ? workers : ctx.agents);
      const langkah: RawPlan["langkah"] = chosen.map((a, i) => ({
        peran: a.roleKey,
        instruksi:
          i === 0
            ? `Kerjakan brief ini sesuai peranmu sebagai ${a.name}: "${clip(text, 200)}". Pakai bahan ruang bila relevan.`
            : `Lanjutkan hasil langkah ${i} sesuai peranmu sebagai ${a.name}.`,
        terima_hasil_dari: i === 0 ? null : i,
      }));
      if (reviewer && REVIEW_WORDS.test(text) && langkah.length < MAX_AGENT_STEPS) {
        langkah.push({
          peran: reviewer.roleKey,
          instruksi: `Periksa hasil langkah ${langkah.length} terhadap brief dan instruksi ruang. Beri temuan dan kesimpulan.`,
          terima_hasil_dari: langkah.length,
        });
      }
      return {
        ringkasan_brief: `[DEMO] Pengguna meminta: "${clip(text, 160)}" di ruang ${ctx.workspace.name}.`,
        perlu_info: false,
        pertanyaan: "",
        langkah,
      };
    },

    async runAgent(call) {
      await sleep(DELAY);
      if (/#uji-gagal/.test(call.triggerMessage) && call.step.position === call.totalSteps && call.attempt === 1) {
        throw new Error("[DEMO] Kegagalan simulasi (#uji-gagal). Coba ulang dari tahap ini.");
      }
      const mats = call.ctx.materials;
      const matLine = mats.length
        ? mats.map((m) => `“${m.title}”`).join(", ")
        : "tidak ada bahan di ruang ini";
      const lines = [
        `**[DEMO] ${call.agent.name} — langkah ${call.step.position}/${call.totalSteps}**`,
        `Instruksi dari Leader: ${call.step.instruction}`,
        `Bahan ruang "${call.ctx.workspace.name}" yang dipakai: ${matLine}.`,
      ];
      if (call.forwarded) {
        lines.push(
          `Leader meneruskan hasil langkah ${call.forwarded.position} (${call.forwarded.agentName}), ${call.forwarded.output.length} karakter. Cuplikan: “${clip(
            call.forwarded.output.replace(/\s+/g, " "),
            140,
          )}”`,
        );
      }
      if (isReviewer(call.agent)) {
        lines.push(
          "Temuan:",
          "1. Struktur sudah mengikuti brief.",
          mats.length ? "2. Rujukan ke bahan ruang sudah ada; cek ulang angka dan nama." : "2. Belum ada bahan pendukung; tambahkan sumber di Bahan ruang.",
          "3. Ini hasil simulasi demo — isi substantif perlu eksekusi nyata.",
          "Kesimpulan: LAYAK dengan catatan.",
        );
      } else {
        const highlights = mats.slice(0, 3).map((m) => `- Dari “${m.title}”: ${clip(m.content.split("\n")[0] ?? "", 100)}`);
        lines.push("Draf:", `- Jawaban untuk brief: ${clip(call.triggerMessage.replace(/#uji-gagal/g, "").trim(), 160)}`, ...highlights);
      }
      return lines.join("\n\n");
    },

    async summarize(ctx, _system, _prompt, results) {
      await sleep(DELAY);
      const names = results.map((r) => r.agentName).join(" → ");
      const main = [...results].reverse().find((r) => !/review/i.test(r.agentRole)) ?? results[results.length - 1];
      const review = results.find((r) => /review/i.test(r.agentRole));
      const issues = ["Mode demo: isi dibuat simulasi, bukan model AI. Isi ANTHROPIC_API_KEY untuk eksekusi nyata."];
      if (ctx.materials.length === 0) issues.push("Ruang ini belum punya bahan; tambahkan bahan agar hasil lebih spesifik.");
      return {
        pesan: `[DEMO] Selesai. Saya menugaskan ${names}. Hasil akhir terlampir.`,
        hasil_akhir: [
          `## Hasil akhir [DEMO] — ${ctx.workspace.name}`,
          main?.output ?? "",
          review ? `---\n**Catatan reviewer:**\n\n${review.output}` : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
        masalah_terbuka: issues,
        perlu_info: false,
        pertanyaan: "",
      } satisfies RawSummary;
    },
  };
}
