"use client";

import { useState } from "react";
import type { Run, TaskDetail, Workspace } from "@/lib/types";
import Markdown from "./Markdown";
import { agentColor, fmtTime, Icon, StatusChip } from "./ui";

function AgentTag({ ws, role, name }: { ws: Workspace; role: string; name: string }) {
  const idx = ws.agents.findIndex((a) => a.roleKey === role);
  const c = agentColor(idx < 0 ? 4 : idx);
  return <span className="tag" style={{ background: c.tag }}>{name}</span>;
}

function Output({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 420;
  return (
    <div className="out">
      <Markdown text={open || !long ? text : `${text.slice(0, 420)}…`} />
      {long && (
        <button className="link" style={{ fontSize: 12.5, marginTop: 6 }} onClick={() => setOpen((v) => !v)}>
          {open ? "Ringkas" : "Lihat lengkap"}
        </button>
      )}
    </div>
  );
}

function RunCard({
  run,
  index,
  latest,
  task,
  ws,
  onRetry,
}: {
  run: Run;
  index: number;
  latest: boolean;
  task: TaskDetail;
  ws: Workspace;
  onRetry: (runId: string, fromPosition?: number) => void;
}) {
  const trigger = task.messages.find((m) => m.id === run.triggerMessageId);
  const canRetry = latest && run.status === "gagal";
  const firstUnfinished = run.steps.find((s) => s.status !== "selesai")?.position ?? run.steps.length + 1;
  const src = run.contextSources;

  return (
    <article className={`run ${latest ? "latest" : ""}`} data-testid="run">
      <div className="run-head">
        <b>Eksekusi #{index + 1}</b>
        <span className={`mode ${run.mode}`} title={run.mode === "demo" ? "Isi teks simulasi (tanpa API key)" : "Eksekusi nyata"}>
          {run.mode === "demo" ? "DEMO" : "LIVE"}
        </span>
        <StatusChip status={run.status} />
        <span className="hint" style={{ marginLeft: "auto" }}>{fmtTime(run.createdAt)}</span>
      </div>

      {src && (
        <div className="ctx" data-testid="run-context">
          Konteks yang diterima: <b>ruang {src.workspaceName}</b> · {src.materials.length} bahan
          {src.materials.length > 0 && ` (${src.materials.map((m) => m.title).join(", ")})`} · {src.messageCount} pesan tugas ini
          {src.relatedTasks.length > 0 && ` · ${src.relatedTasks.length} hasil tugas lain di ruang ini`}
        </div>
      )}

      <div className="timeline">
        {trigger && (
          <div className="ev">
            <div className="who"><span className="tag user">Anda</span><span className="arrow">→</span><span className="tag leader">Leader</span></div>
            <div className="txt">{trigger.content.length > 220 ? `${trigger.content.slice(0, 220)}…` : trigger.content}</div>
          </div>
        )}
        {run.understanding && (
          <div className="ev">
            <div className="who"><span className="tag leader">Leader</span><span className="hint">memahami brief</span></div>
            <div className="txt">{run.understanding}</div>
          </div>
        )}
        {run.status === "merencanakan" && (
          <div className="ev"><div className="who"><span className="tag leader">Leader</span><StatusChip status="merencanakan" /></div></div>
        )}
        {run.failedStage === "rencana" && run.error && (
          <div className="ev fail">
            <div className="who"><span className="tag leader">Leader</span><StatusChip status="gagal" /></div>
            <div className="err">{run.error}</div>
            {canRetry && (
              <button className="btn small" style={{ marginTop: 8 }} onClick={() => onRetry(run.id)} data-testid="retry-plan">
                Coba ulang dari perencanaan
              </button>
            )}
          </div>
        )}

        {run.steps.map((st) => {
          const from = st.receivesFrom ? run.steps.find((x) => x.position === st.receivesFrom) : null;
          return (
            <div key={st.id} className="stack" style={{ gap: 8 }} data-testid={`step-${st.position}`}>
              {from && (
                <div className="ev forward" data-testid="handoff">
                  <div className="who">
                    <span className="tag leader">Leader</span>
                    <span className="hint">meneruskan hasil langkah {from.position}</span>
                    <AgentTag ws={ws} role={from.agentRole} name={from.agentName} />
                    <span className="arrow">→</span>
                    <AgentTag ws={ws} role={st.agentRole} name={st.agentName} />
                  </div>
                </div>
              )}
              <div className="ev">
                <div className="who">
                  <span className="tag leader">Leader</span>
                  <span className="arrow">→</span>
                  <AgentTag ws={ws} role={st.agentRole} name={st.agentName} />
                  <span className="hint">langkah {st.position}/{run.steps.length}</span>
                </div>
                <div className="txt">{st.instruction}</div>
              </div>
              <div className={`ev ${st.status === "gagal" ? "fail" : ""}`}>
                <div className="who">
                  <AgentTag ws={ws} role={st.agentRole} name={st.agentName} />
                  <span className="arrow">→</span>
                  <span className="tag leader">Leader</span>
                  <StatusChip status={st.status} />
                  {st.attempt > 1 && <span className="hint">percobaan ke-{st.attempt}</span>}
                </div>
                {st.output && <Output text={st.output} />}
                {st.error && <div className="err" style={{ marginTop: 4 }}>{st.error}</div>}
                {st.inputPrompt && (
                  <details>
                    <summary>Lihat input lengkap yang diterima agen</summary>
                    <pre>{st.inputPrompt}</pre>
                  </details>
                )}
                {canRetry && run.failedStage === "langkah" && st.position <= firstUnfinished && (
                  <button
                    className="btn small"
                    style={{ marginTop: 8 }}
                    onClick={() => onRetry(run.id, st.position)}
                    data-testid={`retry-step-${st.position}`}
                  >
                    Coba ulang dari langkah {st.position}
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {run.status === "merangkum" && (
          <div className="ev"><div className="who"><span className="tag leader">Leader</span><StatusChip status="merangkum" /></div></div>
        )}
        {run.failedStage === "ringkasan" && (
          <div className="ev fail">
            <div className="who"><span className="tag leader">Leader</span><span className="hint">merangkum</span><StatusChip status="gagal" /></div>
            <div className="err">{run.error}</div>
            {canRetry && (
              <button className="btn small" style={{ marginTop: 8 }} onClick={() => onRetry(run.id)}>Coba ulang ringkasan</button>
            )}
          </div>
        )}
        {(run.status === "selesai" || run.status === "butuh_info") && (
          <div className="ev">
            <div className="who">
              <span className="tag leader">Leader</span><span className="arrow">→</span><span className="tag user">Anda</span>
              <span className="hint">{run.status === "selesai" ? "mengirim hasil akhir" : "meminta informasi tambahan"} · {fmtTime(run.finishedAt)}</span>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

export function ActivityPanel({
  task,
  ws,
  onClose,
  onRetry,
}: {
  task: TaskDetail;
  ws: Workspace;
  onClose: () => void;
  onRetry: (runId: string, fromPosition?: number) => void;
}) {
  const runs = task.runs.map((r, i) => ({ r, i })).reverse();
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" aria-label="Aktivitas Agen" data-testid="activity-panel">
        <div className="bar">
          <div className="grow">
            <h2>Aktivitas Agen</h2>
            <div className="sub">Siapa menerima tugas, apa hasilnya, dan bagaimana hasil diteruskan</div>
          </div>
          <button className="round" onClick={onClose} aria-label="Tutup">{Icon.close}</button>
        </div>
        <div className="scroll" style={{ padding: 14 }}>
          {runs.length === 0 && <div className="empty">Belum ada aktivitas.</div>}
          {runs.map(({ r, i }) => (
            <RunCard key={r.id} run={r} index={i} latest={i === task.runs.length - 1} task={task} ws={ws} onRetry={onRetry} />
          ))}
        </div>
      </aside>
    </>
  );
}
