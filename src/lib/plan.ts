import { MAX_AGENT_STEPS, type AgentRole } from "./types";

// Bentuk mentah yang dikembalikan Leader (model atau demo).
export interface RawPlan {
  ringkasan_brief: string;
  perlu_info: boolean;
  pertanyaan: string;
  langkah: { peran: string; instruksi: string; terima_hasil_dari: number | null }[];
}

export interface RawSummary {
  pesan: string;
  hasil_akhir: string;
  masalah_terbuka: string[];
  perlu_info: boolean;
  pertanyaan: string;
}

export interface PlannedStep {
  agentRole: string;
  agentName: string;
  instruction: string;
  receivesFrom: number | null;
}

export interface ValidPlan {
  understanding: string;
  needsInfo: boolean;
  question: string;
  steps: PlannedStep[];
}

export type PlanValidation = { ok: true; plan: ValidPlan } | { ok: false; error: string };

/**
 * Validasi rencana Leader di backend. Rencana ditolak bila:
 * - memakai peran yang tidak ada di ruang aktif,
 * - lebih dari MAX_AGENT_STEPS langkah,
 * - meneruskan hasil dari langkah yang belum terjadi (agen tidak bisa memanggil agen lain;
 *   hanya Leader yang meneruskan hasil langkah sebelumnya ke langkah berikutnya).
 */
export function validatePlan(raw: RawPlan, agents: AgentRole[]): PlanValidation {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Rencana Leader kosong atau tidak terbaca." };
  const understanding = String(raw.ringkasan_brief ?? "").trim();
  const question = String(raw.pertanyaan ?? "").trim();
  const langkah = Array.isArray(raw.langkah) ? raw.langkah : [];

  if (raw.perlu_info) {
    if (!question) return { ok: false, error: "Leader meminta informasi tambahan tetapi tidak menulis pertanyaannya." };
    if (langkah.length > 0)
      return { ok: false, error: "Leader meminta informasi tambahan sekaligus menjadwalkan agen. Pilih salah satu." };
    return { ok: true, plan: { understanding, needsInfo: true, question, steps: [] } };
  }

  if (langkah.length === 0) return { ok: false, error: "Rencana tidak memiliki langkah agen." };
  if (langkah.length > MAX_AGENT_STEPS)
    return { ok: false, error: `Rencana memiliki ${langkah.length} langkah; maksimal ${MAX_AGENT_STEPS} langkah agen per tugas.` };

  const byKey = new Map(agents.map((a) => [a.roleKey.toLowerCase(), a]));
  const steps: PlannedStep[] = [];
  for (let i = 0; i < langkah.length; i++) {
    const l = langkah[i];
    const pos = i + 1;
    const key = String(l?.peran ?? "").trim().toLowerCase();
    const agent = byKey.get(key);
    if (!agent) {
      return {
        ok: false,
        error: `Langkah ${pos} memakai peran "${l?.peran ?? ""}" yang tidak ada di ruang ini. Peran yang tersedia: ${agents
          .map((a) => a.roleKey)
          .join(", ")}.`,
      };
    }
    const instruction = String(l.instruksi ?? "").trim();
    if (!instruction) return { ok: false, error: `Langkah ${pos} tidak memiliki instruksi.` };
    const from = l.terima_hasil_dari;
    if (from !== null && from !== undefined) {
      if (!Number.isInteger(from) || from < 1 || from >= pos) {
        return {
          ok: false,
          error: `Langkah ${pos} meminta hasil dari langkah ${from}; hanya hasil langkah sebelumnya (1–${pos - 1}) yang bisa diteruskan.`,
        };
      }
    }
    steps.push({
      agentRole: agent.roleKey,
      agentName: agent.name,
      instruction,
      receivesFrom: from ?? null,
    });
  }
  return { ok: true, plan: { understanding, needsInfo: false, question: "", steps } };
}
