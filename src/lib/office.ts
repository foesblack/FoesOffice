import type { TaskEvent } from "./events";
import type { AgentRole, Run, TaskStatus } from "./types";

/**
 * Status kantor saat ini, diturunkan dari database (bukan dari animasi).
 * Dipakai saat kantor dibuka atau di-reload: avatar langsung ditempatkan pada
 * keadaan terkini tanpa memutar ulang animasi lama dan tanpa memulai pekerjaan.
 */
export type AgentPose =
  | "santai" // di area istirahat, tidak terlibat
  | "menunggu" // dijadwalkan di eksekusi ini, belum mulai
  | "mengetik" // duduk di meja dan bekerja
  | "selesai" // hasil sudah dikembalikan ke Leader
  | "perhatian"; // langkahnya gagal

export type LeaderPose = "santai" | "merencanakan" | "memantau" | "merangkum" | "laporan" | "bertanya" | "perhatian";

export interface OfficeAgentState {
  roleKey: string;
  name: string;
  description: string;
  pose: AgentPose;
  position: number | null; // nomor langkah di eksekusi terakhir
  output: string | null;
  error: string | null;
}

export interface OfficeFocus {
  taskId: string;
  title: string;
  status: TaskStatus;
  runId: string | null;
  mode: "demo" | "live" | null;
  scenario: string | null;
  finalResult: string | null;
  openIssues: string[];
  question: string | null;
}

export interface OfficeSnapshot {
  workspace: { id: string; name: string; archived: boolean; templateKey: string | null };
  leader: { pose: LeaderPose; note: string | null };
  agents: OfficeAgentState[];
  focus: OfficeFocus | null;
  lastEventId: number;
  /** Kejadian terakhir tugas yang diikuti, hanya untuk log (tidak diputar ulang). */
  recent: TaskEvent[];
}

export function deriveOffice(
  agents: AgentRole[],
  focus: { task: { id: string; title: string; status: TaskStatus; finalResult: string | null; openIssues: string[] }; run: Run | null; lastLeaderMessage: string | null } | null,
): Pick<OfficeSnapshot, "leader" | "agents" | "focus"> {
  const run = focus?.run ?? null;
  const byRole = new Map<string, Run["steps"][number]>();
  // Langkah terakhir per peran (satu agen bisa muncul lebih dari sekali).
  for (const st of run?.steps ?? []) byRole.set(st.agentRole, st);

  const agentStates: OfficeAgentState[] = agents.map((a) => {
    const st = byRole.get(a.roleKey);
    let pose: AgentPose = "santai";
    if (st) {
      pose =
        st.status === "berjalan"
          ? "mengetik"
          : st.status === "selesai"
            ? "selesai"
            : st.status === "gagal"
              ? "perhatian"
              : run?.status === "gagal"
                ? "santai"
                : "menunggu";
    }
    return {
      roleKey: a.roleKey,
      name: a.name,
      description: a.description,
      pose,
      position: st?.position ?? null,
      output: st?.output ?? null,
      error: st?.error ?? null,
    };
  });

  let leader: OfficeSnapshot["leader"] = { pose: "santai", note: null };
  if (run) {
    switch (run.status) {
      case "merencanakan":
        leader = { pose: "merencanakan", note: "Membaca brief" };
        break;
      case "berjalan":
        leader = { pose: "memantau", note: "Memantau agen" };
        break;
      case "merangkum":
        leader = { pose: "merangkum", note: "Merangkum hasil" };
        break;
      case "selesai":
        leader = { pose: "laporan", note: "Laporan siap" };
        break;
      case "butuh_info":
        leader = { pose: "bertanya", note: "Butuh info dari Anda" };
        break;
      case "gagal":
        leader = { pose: "perhatian", note: "Perlu perhatian" };
        break;
    }
  }

  return {
    leader,
    agents: agentStates,
    focus: focus
      ? {
          taskId: focus.task.id,
          title: focus.task.title,
          status: focus.task.status,
          runId: run?.id ?? null,
          mode: run?.mode ?? null,
          scenario: run?.scenario ?? null,
          finalResult: focus.task.finalResult,
          openIssues: focus.task.openIssues,
          question: run?.status === "butuh_info" ? focus.lastLeaderMessage : null,
        }
      : null,
  };
}
