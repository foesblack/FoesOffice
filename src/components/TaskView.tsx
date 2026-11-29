"use client";

import { useEffect, useRef, useState } from "react";
import type { Run, TaskDetail, Workspace } from "@/lib/types";
import Markdown from "./Markdown";
import { fmtTime, Icon, StatusChip } from "./ui";

function progressText(run: Run | undefined): string | null {
  if (!run) return null;
  if (run.status === "merencanakan") return "Leader membaca brief dan memilih agen…";
  if (run.status === "merangkum") return "Leader merangkum hasil agen…";
  if (run.status === "berjalan") {
    const st = run.steps.find((s) => s.status === "berjalan");
    return st ? `Langkah ${st.position}/${run.steps.length}: ${st.agentName} bekerja…` : "Leader menjalankan agen…";
  }
  return null;
}

function Composer({
  placeholder,
  disabled,
  onSubmit,
  initial = "",
  testId,
}: {
  placeholder: string;
  disabled?: boolean;
  onSubmit: (text: string) => Promise<void>;
  initial?: string;
  testId: string;
}) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(t);
      setText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ background: "var(--bg)" }}>
      {error && <div className="err" style={{ padding: "8px 16px 0" }}>{error}</div>}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <textarea
          className="field"
          rows={2}
          placeholder={placeholder}
          value={text}
          disabled={disabled || busy}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submit();
            }
          }}
          data-testid={`${testId}-input`}
          aria-label={placeholder}
        />
        <button className="btn primary" type="submit" disabled={disabled || busy || !text.trim()} data-testid={`${testId}-send`}>
          {busy ? "Mengirim…" : "Kirim"}
        </button>
      </form>
    </div>
  );
}

export function TaskView({
  ws,
  task,
  mode,
  onBack,
  onSend,
  onOpenActivity,
  onOpenOffice,
  onMenu,
}: {
  ws: Workspace;
  wsIndex: number;
  task: TaskDetail;
  mode: "demo" | "live" | null;
  onBack: () => void;
  onSend: (text: string) => Promise<void>;
  onOpenActivity: () => void;
  onOpenOffice: () => void;
  onMenu: () => void;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  const runsById = new Map(task.runs.map((r) => [r.id, r]));
  const latest = task.runs[task.runs.length - 1];
  const progress = task.status === "berjalan" ? progressText(latest) : null;
  const stepCount = task.runs.reduce((n, r) => n + r.steps.length, 0);
  const latestMode = latest?.mode;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [task.messages.length, progress, task.finalResult]);

  async function copyResult() {
    if (task.finalResult) await navigator.clipboard?.writeText(task.finalResult).catch(() => {});
  }

  return (
    <>
      <div className="bar">
        <button className="round mobile-only" onClick={onMenu} aria-label="Buka daftar ruang">{Icon.menu}</button>
        <button className="round back-desktop" style={{ display: "none" }} onClick={onBack} aria-label="Kembali ke daftar tugas">
          {Icon.back}
        </button>
        <div className="grow">
          <h1 data-testid="task-title">{task.title}</h1>
          <div className="sub">{ws.name} · dibuat {fmtTime(task.createdAt)}</div>
        </div>
        <span data-testid="task-status"><StatusChip status={task.status} /></span>
        <button className="btn small" onClick={onOpenOffice} data-testid="task-open-office" title="Lihat di Kantor Virtual">
          Kantor
        </button>
        <button className="btn small" onClick={onOpenActivity} data-testid="open-activity">
          {Icon.activity}
          <span className="hide-mobile">Aktivitas Agen</span>
          <span style={{ fontFamily: "var(--mono)" }}>{stepCount}</span>
        </button>
      </div>

      <div className="scroll">
        <div className="thread" data-testid="thread">
          {task.messages.map((m) => {
            const run = m.runId ? runsById.get(m.runId) : undefined;
            return (
              <div key={m.id} className={`bubble ${m.sender}`} data-testid={`msg-${m.sender}`}>
                <div className="head">
                  <span className={`tag ${m.sender}`}>{m.sender === "user" ? "Anda" : "Leader"}</span>
                  <span className="arrow">→</span>
                  <span className="to">{m.sender === "user" ? "Leader" : "Anda"}</span>
                  {run && <span className={`mode ${run.mode}`}>{run.mode === "demo" ? "DEMO" : "LIVE"}</span>}
                  <span className="time">{fmtTime(m.createdAt)}</span>
                </div>
                <Markdown text={m.content} />
                {run && run.steps.length > 0 && (
                  <div className="hint" style={{ marginTop: 8 }}>
                    Agen: {run.steps.map((s) => s.agentName).join(" → ")} ·{" "}
                    <button className="link" onClick={onOpenActivity}>lihat aktivitas</button>
                  </div>
                )}
              </div>
            );
          })}
          {progress && (
            <div className="typing" data-testid="progress">
              <span className="dot pulse" style={{ background: "var(--accent)" }} /> {progress}
            </div>
          )}
        </div>

        {task.finalResult && (
          <section className="card result" data-testid="final-result" aria-label="Hasil akhir">
            <div className="top">
              <h3>Hasil akhir</h3>
              {latestMode && <span className={`mode ${latestMode}`}>{latestMode === "demo" ? "DEMO" : "LIVE"}</span>}
              <button className="btn small ghost" onClick={copyResult}>Salin</button>
            </div>
            <Markdown text={task.finalResult} />
            {task.openIssues.length > 0 && (
              <div className="issues">
                <b>Belum selesai / perlu keputusan Anda</b>
                <ul>{task.openIssues.map((i, k) => <li key={k}>{i}</li>)}</ul>
              </div>
            )}
          </section>
        )}
        <div ref={endRef} />
      </div>

      <Composer
        testId="reply"
        placeholder={
          ws.archivedAt
            ? "Ruang diarsipkan"
            : task.status === "berjalan"
              ? "Leader sedang bekerja…"
              : task.status === "butuh_info"
                ? "Jawab pertanyaan Leader…"
                : "Tulis pesan untuk Leader…"
        }
        disabled={task.status === "berjalan" || !!ws.archivedAt}
        onSubmit={onSend}
      />
      {mode === "demo" && (
        <div className="hint" style={{ padding: "0 16px 10px", background: "var(--bg)" }}>
          Mode demo: alur orkestrasi nyata, isi teks simulasi berlabel [DEMO].
        </div>
      )}
    </>
  );
}

export function NewTaskView({
  ws,
  hasTasks,
  onBack,
  onStart,
  onMenu,
  onOpenMaterials,
}: {
  ws: Workspace;
  hasTasks: boolean;
  onBack: () => void;
  onStart: (text: string) => Promise<void>;
  onMenu: () => void;
  onOpenMaterials: () => void;
}) {
  const [draft, setDraft] = useState("");
  return (
    <>
      <div className="bar">
        <button className="round mobile-only" onClick={onMenu} aria-label="Buka daftar ruang">{Icon.menu}</button>
        {hasTasks && (
          <button className="round back-desktop" style={{ display: "none" }} onClick={onBack} aria-label="Kembali ke daftar tugas">
            {Icon.back}
          </button>
        )}
        <div className="grow">
          <h1>Tugas baru</h1>
          <div className="sub">di ruang {ws.name}</div>
        </div>
      </div>
      <div className="scroll">
        <div className="thread">
          <div className="card">
            <h3>Beri brief ke Leader</h3>
            <p className="hint" style={{ marginTop: 0 }}>
              Leader membaca brief, memilih agen dari ruang <b>{ws.name}</b> ({ws.agents.map((a) => a.name).join(", ")}), lalu
              merangkum hasilnya. Konteks yang dipakai hanya bahan dan riwayat ruang ini.
            </p>
            <div className="row" style={{ gap: 6 }}>
              <button className="chip" onClick={onOpenMaterials}>Bahan ruang: {ws.materials.length}</button>
              {ws.materials.slice(0, 4).map((m) => (
                <span key={m.id} className="chip" style={{ color: "var(--muted)" }}>{m.title}</span>
              ))}
            </div>
            {ws.exampleTasks.length > 0 && (
              <>
                <label className="lbl">Contoh tugas (ketuk untuk memakai)</label>
                <div className="examples">
                  {ws.exampleTasks.map((t, i) => (
                    <button key={i} className="example" onClick={() => setDraft(t)}>{t}</button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      <Composer
        key={draft}
        testId="brief"
        initial={draft}
        placeholder={ws.archivedAt ? "Ruang diarsipkan" : "Tulis brief untuk Leader…"}
        disabled={!!ws.archivedAt}
        onSubmit={onStart}
      />
    </>
  );
}
