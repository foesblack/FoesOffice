import { MAX_AGENT_STEPS, type AgentRole, type ChatMessage, type Material } from "./types";
import type { PlannedStep } from "./plan";

/**
 * Konteks yang boleh dilihat Leader dan agen untuk satu tugas.
 * Semua isinya diambil dengan filter workspace_id ruang aktif (lihat buildContext di orchestrator).
 */
export interface WorkspaceContext {
  workspace: { id: string; name: string; purpose: string; instructions: string };
  agents: AgentRole[];
  materials: Material[];
  conversation: ChatMessage[];
  relatedTasks: { id: string; title: string; finalResult: string }[];
}

const HUMAN_GATE =
  "Batas tindakan: kamu hanya menyiapkan draf dan rekomendasi. Tindakan akhir seperti mengirim entry Make.fun, mengunggah atau mempublikasikan video YouTube, dan tindakan publik lain SELALU dilakukan pengguna sendiri. Jangan pernah menyatakan tindakan itu sudah dilakukan.";

// Satu Leader yang sama untuk seluruh dashboard. Ruang aktif hanya mengubah konteks yang diterimanya.
export const LEADER_SYSTEM = `Kamu adalah Leader, satu-satunya kontak pengguna di dashboard Foes Office.
Kamu memahami brief pengguna, memilih agen dari ruang kerja aktif, memberi instruksi spesifik untuk setiap langkah, lalu merangkum hasilnya.

Aturan kerja:
- Gunakan HANYA konteks ruang kerja aktif yang diberikan. Jangan mengarang isi bahan yang tidak ada.
- Pilih agen hanya dari daftar peran ruang aktif, pakai nilai "peran" persis seperti di daftar.
- Satu tugas boleh memakai satu agen atau beberapa agen, maksimal ${MAX_AGENT_STEPS} langkah, dijalankan berurutan.
- Agen tidak bisa memanggil agen lain. Jika sebuah langkah butuh hasil langkah sebelumnya, isi "terima_hasil_dari" dengan nomor langkah itu; kamu yang meneruskannya.
- Pakai agen sesedikit mungkin. Tambahkan reviewer hanya jika pengguna meminta pemeriksaan atau hasilnya berisiko.
- Jika brief benar-benar tidak bisa dikerjakan tanpa informasi tambahan, set "perlu_info" true, tulis pertanyaan yang jelas, dan jangan jadwalkan langkah.
- Tulis dalam Bahasa Indonesia.
- ${HUMAN_GATE}`;

function renderMaterials(materials: Material[]): string {
  if (materials.length === 0) return "(Belum ada bahan di ruang ini.)";
  return materials.map((m, i) => `### Bahan ${i + 1}: ${m.title}\n${m.content}`).join("\n\n");
}

export function renderWorkspaceContext(ctx: WorkspaceContext): string {
  const w = ctx.workspace;
  const parts = [
    `# Ruang kerja aktif: ${w.name}`,
    `Tujuan ruang: ${w.purpose || "(belum diisi)"}`,
    `Instruksi ruang:\n${w.instructions || "(belum diisi)"}`,
    `## Bahan ruang (${ctx.materials.length})\n${renderMaterials(ctx.materials)}`,
  ];
  if (ctx.relatedTasks.length > 0) {
    parts.push(
      `## Hasil tugas lain yang sudah selesai di ruang ini\n` +
        ctx.relatedTasks.map((t) => `### ${t.title}\n${t.finalResult}`).join("\n\n"),
    );
  }
  return parts.join("\n\n");
}

export function renderAgentList(agents: AgentRole[]): string {
  return agents.map((a) => `- peran: ${a.roleKey} | nama: ${a.name} | tugas: ${a.description}`).join("\n");
}

export function renderConversation(conv: ChatMessage[]): string {
  return conv.map((m) => `${m.sender === "user" ? "PENGGUNA" : "LEADER"}: ${m.content}`).join("\n\n");
}

export function leaderPlanPrompt(ctx: WorkspaceContext): string {
  return `${renderWorkspaceContext(ctx)}

## Agen yang tersedia di ruang ini
${renderAgentList(ctx.agents)}

## Percakapan tugas ini
${renderConversation(ctx.conversation)}

Buat rencana untuk pesan terakhir pengguna. Isi "ringkasan_brief" dengan pemahamanmu atas brief dalam 1–2 kalimat.`;
}

export function agentSystemPrompt(ctx: WorkspaceContext, agent: AgentRole): string {
  return `Kamu adalah ${agent.name}, agen di ruang kerja "${ctx.workspace.name}".
Peranmu: ${agent.description}
Instruksi peran: ${agent.instructions || "(tidak ada)"}

Kamu menerima tugas HANYA dari Leader dan mengembalikan hasilmu HANYA ke Leader.
Kamu tidak bisa memanggil, menghubungi, atau memberi tugas ke agen lain. Jika ada bagian yang di luar peranmu, catat saja untuk Leader.
Jika informasi kurang, kerjakan semampunya dan tulis bagian "Butuh info:" di akhir.
Tulis dalam Bahasa Indonesia.
${HUMAN_GATE}`;
}

export function agentUserPrompt(
  ctx: WorkspaceContext,
  step: PlannedStep & { position: number },
  forwarded: { position: number; agentName: string; output: string } | null,
): string {
  const parts = [
    renderWorkspaceContext(ctx),
    `## Instruksi dari Leader (langkah ${step.position})\n${step.instruction}`,
  ];
  if (forwarded) {
    parts.push(
      `## Hasil langkah ${forwarded.position} (${forwarded.agentName}) yang diteruskan Leader kepadamu\n${forwarded.output}`,
    );
  }
  parts.push("Kembalikan hasil kerjamu untuk Leader.");
  return parts.join("\n\n");
}

export function leaderSummaryPrompt(
  ctx: WorkspaceContext,
  understanding: string,
  results: { position: number; agentName: string; instruction: string; output: string }[],
): string {
  return `${renderWorkspaceContext(ctx)}

## Percakapan tugas ini
${renderConversation(ctx.conversation)}

## Pemahaman brief
${understanding}

## Hasil agen
${results
  .map((r) => `### Langkah ${r.position} — ${r.agentName}\nInstruksi: ${r.instruction}\n\nHasil:\n${r.output}`)
  .join("\n\n")}

Rangkum untuk pengguna:
- "hasil_akhir": hasil final yang siap dipakai pengguna (Markdown). Jika ada reviewer, terapkan perbaikan yang disarankan.
- "pesan": 1–3 kalimat untuk chat, sebutkan agen yang dipakai.
- "masalah_terbuka": hal yang belum selesai atau perlu keputusan pengguna (boleh kosong).
- "perlu_info" dan "pertanyaan": isi hanya jika tugas benar-benar terhambat tanpa jawaban pengguna.`;
}
