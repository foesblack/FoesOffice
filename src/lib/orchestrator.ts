import { validatePlan, type PlannedStep } from "./plan";
import {
  agentSystemPrompt,
  agentUserPrompt,
  LEADER_SYSTEM,
  leaderPlanPrompt,
  leaderSummaryPrompt,
  type WorkspaceContext,
} from "./prompts";
import { createAnthropicProvider } from "./providers/anthropic";
import { createDemoProvider } from "./providers/demo";
import type { LeaderProvider } from "./providers/types";
import {
  addMessage,
  createRun,
  createTask,
  getRun,
  getTaskRow,
  getWorkspace,
  hasActiveRun,
  HttpError,
  listMessages,
  listRelatedFinishedTasks,
  listRuns,
  replaceSteps,
  setTaskState,
  updateRun,
  updateStep,
} from "./repo";
import { LEADER, recordAgentMessage, USER } from "./agentMessages";
import { emitEvent, type TaskEventPayload, type TaskEventType } from "./events";
import type { ContextSources, Run, RunMode } from "./types";

function ev(run: Pick<Run, "id" | "taskId" | "workspaceId">, type: TaskEventType, payload: TaskEventPayload = {}) {
  emitEvent({ workspaceId: run.workspaceId, taskId: run.taskId, runId: run.id, type, payload });
}

const excerpt = (t: string, n = 240) => (t.length > n ? `${t.slice(0, n).trimEnd()}…` : t);

export function activeMode(): RunMode {
  if (process.env.RUANG_KERJA_MODE === "demo") return "demo";
  return process.env.ANTHROPIC_API_KEY ? "live" : "demo";
}

function providerFor(mode: RunMode, scenario: string | null): LeaderProvider {
  if (mode === "live") {
    if (!process.env.ANTHROPIC_API_KEY) throw new Error("Eksekusi ini memakai mode live, tetapi ANTHROPIC_API_KEY tidak tersedia.");
    return createAnthropicProvider();
  }
  return createDemoProvider({ scenario });
}

/**
 * Satu-satunya pintu masuk konteks untuk Leader dan agen.
 * Ruang ditentukan dari tugas itu sendiri, dan setiap query difilter workspace_id,
 * sehingga chat dan bahan ruang lain tidak pernah ikut masuk.
 */
export function buildContext(taskId: string): { ctx: WorkspaceContext; sources: ContextSources } {
  const task = getTaskRow(taskId);
  const ws = getWorkspace(task.workspaceId);
  const conversation = listMessages(taskId, ws.id);
  const relatedTasks = listRelatedFinishedTasks(ws.id, taskId);
  // Pengaman: semua data yang dimuat wajib berasal dari ruang tugas ini.
  for (const m of ws.materials) if (m.workspaceId !== ws.id) throw new Error("Bahan dari ruang lain terdeteksi.");
  const ctx: WorkspaceContext = {
    workspace: { id: ws.id, name: ws.name, purpose: ws.purpose, instructions: ws.instructions },
    agents: ws.agents,
    materials: ws.materials,
    conversation,
    relatedTasks,
  };
  const sources: ContextSources = {
    workspaceId: ws.id,
    workspaceName: ws.name,
    materials: ws.materials.map((m) => ({ id: m.id, title: m.title })),
    messageCount: conversation.length,
    relatedTasks: relatedTasks.map((t) => ({ id: t.id, title: t.title })),
  };
  return { ctx, sources };
}

const MAX_MESSAGE_CHARS = 20_000;

function checkMessage(text: string) {
  const t = text.trim();
  if (!t) throw new HttpError(400, "Pesan tidak boleh kosong.");
  if (t.length > MAX_MESSAGE_CHARS) throw new HttpError(400, `Pesan maksimal ${MAX_MESSAGE_CHARS} karakter. Simpan teks panjang sebagai Bahan.`);
  return t;
}

export function startTask(
  workspaceId: string,
  text: string,
  opts: { mode?: RunMode; scenario?: string | null } = {},
): { taskId: string; runId: string } {
  const msg = checkMessage(text);
  const firstLine = msg.split("\n")[0];
  const task = createTask(workspaceId, firstLine.length > 70 ? `${firstLine.slice(0, 70).trimEnd()}…` : firstLine);
  const runId = sendMessage(task.id, msg, opts);
  return { taskId: task.id, runId };
}

export function sendMessage(taskId: string, text: string, opts: { mode?: RunMode; scenario?: string | null } = {}): string {
  const msg = checkMessage(text);
  const task = getTaskRow(taskId);
  if (getWorkspace(task.workspaceId).archivedAt) throw new HttpError(409, "Ruang ini diarsipkan. Pulihkan dulu untuk melanjutkan tugas.");
  if (hasActiveRun(taskId)) throw new HttpError(409, "Leader masih mengerjakan pesan sebelumnya. Tunggu sampai selesai.");
  const userMsg = addMessage(taskId, "user", msg);
  const run = createRun(taskId, userMsg.id, opts.mode ?? activeMode(), opts.scenario ?? null);
  setTaskState(taskId, { status: "berjalan" });
  ev(run, "tugas_dimulai", { brief: excerpt(msg, 160), mode: run.mode, scenario: run.scenario });
  recordAgentMessage(run, { kind: "brief", sender: USER, recipient: LEADER, content: msg });
  launch(run.id, { kind: "rencana" });
  return run.id;
}

type StartPoint = { kind: "rencana" } | { kind: "langkah"; position: number } | { kind: "ringkasan" };

export function retryRun(taskId: string, runId: string, fromPosition?: number): void {
  const run = getRun(runId);
  if (run.taskId !== taskId) throw new HttpError(404, "Eksekusi tidak ditemukan di tugas ini.");
  const runs = listRuns(taskId);
  if (runs[runs.length - 1]?.id !== runId) throw new HttpError(409, "Hanya eksekusi terakhir yang bisa dicoba ulang.");
  if (run.status !== "gagal") throw new HttpError(409, "Hanya eksekusi yang gagal yang bisa dicoba ulang.");
  if (hasActiveRun(taskId)) throw new HttpError(409, "Masih ada eksekusi yang berjalan.");

  let start: StartPoint;
  if (run.failedStage === "rencana" || run.steps.length === 0) {
    start = { kind: "rencana" };
  } else if (run.failedStage === "ringkasan" && fromPosition === undefined) {
    start = { kind: "ringkasan" };
  } else {
    const firstUnfinished = run.steps.find((st) => st.status !== "selesai")?.position ?? run.steps.length + 1;
    const pos = fromPosition ?? firstUnfinished;
    if (!Number.isInteger(pos) || pos < 1 || pos > Math.min(firstUnfinished, run.steps.length)) {
      throw new HttpError(400, `Coba ulang hanya bisa dimulai dari langkah 1–${Math.min(firstUnfinished, run.steps.length)}.`);
    }
    for (const st of run.steps) {
      if (st.position >= pos) updateStep(st.id, { status: "menunggu", output: null, error: null, started: false, finished: false });
    }
    start = { kind: "langkah", position: pos };
  }
  updateRun(runId, { status: start.kind === "rencana" ? "merencanakan" : "berjalan", failedStage: null, error: null, finished: false });
  setTaskState(taskId, { status: "berjalan" });
  ev(run, "coba_ulang", { stage: start.kind, position: start.kind === "langkah" ? start.position : undefined });
  recordAgentMessage(run, {
    kind: "status",
    sender: USER,
    recipient: LEADER,
    summary: start.kind === "langkah" ? `Coba ulang dari langkah ${start.position}.` : start.kind === "rencana" ? "Coba ulang dari perencanaan." : "Coba ulang ringkasan.",
  });
  launch(runId, start);
}

function launch(runId: string, start: StartPoint) {
  // Dijalankan di latar belakang; status disimpan di database dan dibaca klien lewat polling.
  void executeRun(runId, start).catch((err) => {
    console.error("[orchestrator] galat tak terduga", err);
    try {
      failRun(runId, "langkah", err instanceof Error ? err.message : String(err));
    } catch {
      /* abaikan */
    }
  });
}

function failRun(runId: string, stage: "rencana" | "langkah" | "ringkasan", error: string) {
  const run = getRun(runId);
  updateRun(runId, { status: "gagal", failedStage: stage, error, finished: true });
  setTaskState(run.taskId, { status: "gagal" });
  ev(run, "tugas_gagal", { stage, error: excerpt(error) });
  const where = stage === "rencana" ? "saat menyusun rencana" : stage === "ringkasan" ? "saat merangkum hasil" : "di salah satu langkah agen";
  recordAgentMessage(run, { kind: "gagal", sender: LEADER, recipient: USER, summary: excerpt(`Tugas terhenti ${where}: ${error}`) });
  addMessage(run.taskId, "leader", `Tugas terhenti ${where}: ${error}\n\nBuka Aktivitas Agen untuk mencoba ulang dari tahap itu.`, runId);
}

async function executeRun(runId: string, start: StartPoint): Promise<void> {
  let run: Run = getRun(runId);
  const provider = providerFor(run.mode, run.scenario);
  const { ctx, sources } = buildContext(run.taskId);
  updateRun(runId, { contextSources: sources });
  const triggerMessage = ctx.conversation.find((m) => m.id === run.triggerMessageId)?.content ?? "";

  // 1) Leader memahami brief dan memilih agen.
  if (start.kind === "rencana") {
    updateRun(runId, { status: "merencanakan" });
    let raw;
    try {
      raw = await provider.plan(ctx, LEADER_SYSTEM, leaderPlanPrompt(ctx));
    } catch (err) {
      return failRun(runId, "rencana", err instanceof Error ? err.message : String(err));
    }
    const v = validatePlan(raw, ctx.agents);
    if (!v.ok) return failRun(runId, "rencana", `Rencana Leader ditolak validasi backend. ${v.error}`);
    if (v.plan.needsInfo) {
      updateRun(runId, { status: "butuh_info", understanding: v.plan.understanding, finished: true });
      setTaskState(run.taskId, { status: "butuh_info" });
      addMessage(run.taskId, "leader", v.plan.question, runId);
      ev(run, "butuh_info", { question: excerpt(v.plan.question) });
      recordAgentMessage(run, { kind: "pertanyaan", sender: LEADER, recipient: USER, content: v.plan.question });
      return;
    }
    replaceSteps(runId, v.plan.steps);
    updateRun(runId, { understanding: v.plan.understanding });
    run = getRun(runId);
    ev(run, "rencana_siap", {
      steps: run.steps.map((s) => ({ position: s.position, role: s.agentRole, name: s.agentName, receivesFrom: s.receivesFrom })),
    });
    recordAgentMessage(run, {
      kind: "rencana",
      sender: LEADER,
      recipient: { id: "tim", name: "Tim" },
      summary: `Leader memilih: ${run.steps.map((s) => s.agentName).join(" → ")}`,
      content: v.plan.understanding || null,
    });
  }

  // 2) Agen dijalankan berurutan. Hanya orkestrator yang memanggil agen;
  //    agen tidak punya alat untuk memanggil agen lain.
  if (start.kind !== "ringkasan") {
    updateRun(runId, { status: "berjalan" });
    const from = start.kind === "langkah" ? start.position : 1;
    for (const st of run.steps) {
      if (st.position < from) continue;
      const agent = ctx.agents.find((a) => a.roleKey === st.agentRole);
      if (!agent) {
        updateStep(st.id, { status: "gagal", error: `Peran "${st.agentRole}" sudah tidak ada di ruang ini.`, finished: true });
        return failRun(runId, "langkah", `Langkah ${st.position}: peran "${st.agentRole}" sudah dihapus dari ruang.`);
      }
      let forwarded: { position: number; agentName: string; output: string } | null = null;
      if (st.receivesFrom) {
        const src = getRun(runId).steps.find((x) => x.position === st.receivesFrom);
        if (!src || src.status !== "selesai" || !src.output) {
          updateStep(st.id, { status: "gagal", error: `Hasil langkah ${st.receivesFrom} belum tersedia.`, finished: true });
          return failRun(runId, "langkah", `Langkah ${st.position} butuh hasil langkah ${st.receivesFrom} yang belum tersedia.`);
        }
        forwarded = { position: src.position, agentName: src.agentName, output: src.output };
      }
      const step: PlannedStep & { position: number } = {
        agentRole: st.agentRole,
        agentName: st.agentName,
        instruction: st.instruction,
        receivesFrom: st.receivesFrom,
        position: st.position,
      };
      if (forwarded) {
        const fromPos = forwarded.position;
        ev(run, "serah_terima", {
          fromPosition: fromPos,
          fromRole: run.steps.find((x) => x.position === fromPos)?.agentRole,
          fromName: forwarded.agentName,
          position: st.position,
          role: st.agentRole,
          name: st.agentName,
        });
      }
      ev(run, "langkah_mulai", { position: st.position, role: st.agentRole, name: st.agentName });
      const system = agentSystemPrompt(ctx, agent);
      const prompt = agentUserPrompt(ctx, step, forwarded);
      const agentRef = { id: agent.roleKey, name: agent.name };
      // Dicatat dari objek yang sama dengan yang dikirim ke agen (step.instruction & forwarded.output).
      recordAgentMessage(run, {
        kind: forwarded ? "bahan" : "instruksi",
        sender: LEADER,
        recipient: agentRef,
        stepPosition: st.position,
        content: step.instruction,
        material: forwarded?.output ?? null,
        materialFrom: forwarded?.agentName ?? null,
      });
      updateStep(st.id, {
        status: "berjalan",
        inputPrompt: `[SYSTEM]\n${system}\n\n[PESAN]\n${prompt}`,
        error: null,
        bumpAttempt: true,
        started: true,
        finished: false,
      });
      try {
        const output = await provider.runAgent({
          ctx,
          agent,
          step,
          totalSteps: run.steps.length,
          forwarded,
          system,
          prompt,
          attempt: st.attempt + 1,
          triggerMessage,
        });
        updateStep(st.id, { status: "selesai", output, finished: true });
        ev(run, "langkah_selesai", { position: st.position, role: st.agentRole, name: st.agentName, excerpt: excerpt(output) });
        recordAgentMessage(run, { kind: "hasil", sender: agentRef, recipient: LEADER, stepPosition: st.position, content: output });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        updateStep(st.id, { status: "gagal", error: message, finished: true });
        ev(run, "langkah_gagal", { position: st.position, role: st.agentRole, name: st.agentName, error: excerpt(message) });
        recordAgentMessage(run, { kind: "gagal", sender: agentRef, recipient: LEADER, stepPosition: st.position, summary: excerpt(message) });
        return failRun(runId, "langkah", `Langkah ${st.position} (${st.agentName}) gagal: ${message}`);
      }
    }
  }

  // 3) Leader merangkum hasil akhir.
  updateRun(runId, { status: "merangkum" });
  run = getRun(runId);
  const results = run.steps.map((st) => ({
    position: st.position,
    agentName: st.agentName,
    agentRole: st.agentRole,
    instruction: st.instruction,
    output: st.output ?? "",
  }));
  let summary;
  try {
    summary = await provider.summarize(ctx, LEADER_SYSTEM, leaderSummaryPrompt(ctx, run.understanding ?? "", results), results);
  } catch (err) {
    return failRun(runId, "ringkasan", err instanceof Error ? err.message : String(err));
  }
  const issues = (summary.masalah_terbuka ?? []).map((s) => s.trim()).filter(Boolean);
  const blocked = summary.perlu_info && summary.pertanyaan.trim().length > 0;
  const chat = [summary.pesan.trim(), blocked ? `Pertanyaan: ${summary.pertanyaan.trim()}` : ""].filter(Boolean).join("\n\n");
  setTaskState(run.taskId, {
    status: blocked ? "butuh_info" : "selesai",
    finalResult: summary.hasil_akhir,
    openIssues: issues,
  });
  updateRun(runId, { status: blocked ? "butuh_info" : "selesai", finished: true });
  addMessage(run.taskId, "leader", chat || "Selesai.", runId);
  recordAgentMessage(run, {
    kind: blocked ? "pertanyaan" : "laporan",
    sender: LEADER,
    recipient: USER,
    summary: excerpt(blocked ? summary.pertanyaan : summary.pesan || "Laporan siap.", 160),
    content: blocked ? summary.pertanyaan : summary.hasil_akhir,
  });
  if (blocked) ev(run, "butuh_info", { question: excerpt(summary.pertanyaan) });
  else ev(run, "laporan_siap", { excerpt: excerpt(summary.hasil_akhir, 400) });
}
