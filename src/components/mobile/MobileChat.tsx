"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AgentMessage } from "@/lib/agentMessages";
import type { TaskDetail, Workspace } from "@/lib/types";
import { Avatar } from "../Avatar";
import Markdown from "../Markdown";
import { agentColor, fmtWIB, StatusChip } from "../ui";
import { useAgentMessages } from "../useAgentMessages";

export type ChatFilter = "semua" | "saya" | "antaragen";

const KIND: Record<AgentMessage["kind"], string> = {
  brief: "Brief",
  rencana: "Rencana",
  instruksi: "Instruksi",
  bahan: "Instruksi + bahan",
  hasil: "Hasil",
  gagal: "Gagal",
  laporan: "Laporan",
  pertanyaan: "Pertanyaan",
  status: "Status",
};

const isUserLeader = (id: string) => id === "user" || id === "leader";

export function filterMessages(list: AgentMessage[], f: ChatFilter) {
  if (f === "saya") return list.filter((m) => isUserLeader(m.sender.id) && isUserLeader(m.recipient.id));
  if (f === "antaragen") return list.filter((m) => !(isUserLeader(m.sender.id) && isUserLeader(m.recipient.id)));
  return list;
}

function colorsFor(id: string, ws: Workspace) {
  if (id === "user") return { bg: "var(--user-bg)", line: "var(--user-line)", tag: "var(--user-tag)", fg: "#fff" };
  if (id === "leader") return { bg: "var(--card)", line: "var(--ink-2)", tag: "var(--leader-bg)", fg: "var(--leader-fg)" };
  if (id === "tim") return { bg: "transparent", line: "var(--line)", tag: "var(--muted)", fg: "var(--bg)" };
  const i = Math.max(0, ws.agents.findIndex((a) => a.roleKey === id));
  const c = agentColor(i);
  return { bg: c.bg, line: c.border, tag: c.tag, fg: "#fff" };
}

function avatarOf(id: string, ws: Workspace, size = 34) {
  if (id === "user") return <Avatar who="user" size={size} label="Anda" />;
  if (id === "leader") return <Avatar who="leader" size={size} label="Leader" />;
  if (id === "tim") return <Avatar who="tim" size={size} label="Tim" />;
  const i = Math.max(0, ws.agents.findIndex((a) => a.roleKey === id));
  return <Avatar who="agent" index={i} color={agentColor(i).tag} size={size} label={id} />;
}

function Card({ m, ws }: { m: AgentMessage; ws: Workspace }) {
  const [more, setMore] = useState(false);
  const [mat, setMat] = useState(false);
  const c = colorsFor(m.sender.id, ws);
  const long = (m.content?.length ?? 0) > 360;
  const body = m.isStatus ? null : m.kind === "laporan" ? m.content : m.content ?? m.summary;
  return (
    <li
      className={`mcard ${m.isStatus ? "status" : ""}`}
      style={{ background: m.isStatus ? undefined : c.bg, borderColor: c.line }}
      data-testid="mmsg"
      data-from={m.sender.id}
      data-to={m.recipient.id}
      data-kind={m.kind}
    >
      <div className="mcard-head">
        {avatarOf(m.sender.id, ws)}
        <span className="tag" style={{ background: c.tag, color: c.fg }}>{m.sender.name}</span>
        <span className="arrow">→</span>
        <span className="to">{m.recipient.name}</span>
        <time className="mcard-time" dateTime={m.createdAt}>{fmtWIB(m.createdAt)}</time>
      </div>
      {m.isStatus ? (
        <div className="mcard-status">{m.summary}</div>
      ) : (
        <>
          {m.kind === "laporan" && <p className="mcard-lead">{m.summary}</p>}
          {body && (
            <div className={`mcard-body ${long && !more ? "clamp" : ""}`}>
              <Markdown text={body} />
            </div>
          )}
          {long && (
            <button className="link mcard-more" onClick={() => setMore((v) => !v)}>
              {more ? "Ringkas" : "Selengkapnya"}
            </button>
          )}
          {m.material && (
            <div className="mcard-mat">
              <button className="link" onClick={() => setMat((v) => !v)} aria-expanded={mat} data-testid="mmsg-material-toggle">
                {mat ? "Tutup bahan" : `Bahan dari ${m.materialFrom ?? "langkah sebelumnya"}`}
              </button>
              {mat && <pre className="amsg-material" data-testid="mmsg-material">{m.material}</pre>}
            </div>
          )}
        </>
      )}
      <div className="mcard-foot">
        <span className={`chip k-${m.kind}`}>{KIND[m.kind]}</span>
        {m.mode === "demo" && <span className="mode demo" data-testid="mmsg-demo">Demo</span>}
        {m.derived && <span className="hint" style={{ fontSize: 11.5 }}>dari data langkah</span>}
      </div>
    </li>
  );
}

export function MobileChat({
  ws,
  taskId,
  task,
  onSend,
  onNewTask,
  onComposerFocus,
}: {
  ws: Workspace;
  taskId: string | null;
  task: TaskDetail | null;
  onSend: (text: string) => Promise<void>;
  onNewTask: () => void;
  onComposerFocus: (focused: boolean) => void;
}) {
  const { messages, error } = useAgentMessages(taskId);
  const [filter, setFilter] = useState<ChatFilter>("semua");
  const shown = useMemo(() => filterMessages(messages, filter), [messages, filter]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sendErr, setSendErr] = useState<string | null>(null);
  const [unread, setUnread] = useState(0);
  const listRef = useRef<HTMLOListElement>(null);
  const atBottom = useRef(true);
  const prevLen = useRef(0);
  const prevKey = useRef("");

  const toBottom = (smooth = false) => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    atBottom.current = true;
    setUnread(0);
  };

  // Pesan baru: ikut turun hanya jika pengguna sudah di bawah; jika sedang membaca pesan lama, tampilkan tombol.
  useLayoutEffect(() => {
    const key = `${taskId}|${filter}`;
    const len = shown.length;
    if (key !== prevKey.current || prevLen.current === 0) {
      prevKey.current = key;
      prevLen.current = len;
      toBottom();
      return;
    }
    if (len > prevLen.current) {
      const added = len - prevLen.current; // dihitung sekarang, sebelum prevLen diperbarui
      if (atBottom.current) toBottom();
      else setUnread((u) => u + added);
    }
    prevLen.current = len;
  }, [shown.length, taskId, filter]);

  // Saat keyboard muncul (tinggi area berubah), pertahankan posisi bawah.
  useEffect(() => {
    const el = listRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const running = task?.status === "berjalan";
  const archived = !!ws.archivedAt;

  async function submit() {
    const t = text.trim();
    if (!t || busy || running || archived) return;
    setBusy(true);
    setSendErr(null);
    try {
      await onSend(t);
      setText("");
      toBottom();
    } catch (e) {
      setSendErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mchat">
      <div className="mchat-top">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2>Chat Ruangan</h2>
          <div className="sub" data-testid="mchat-task">
            {task ? task.title : "Tugas baru — tulis brief untuk Leader"}
          </div>
        </div>
        {task && <StatusChip status={task.status} />}
        {taskId && (
          <button className="btn small" onClick={onNewTask} data-testid="mchat-new">
            + Baru
          </button>
        )}
      </div>

      <div className="mchat-card">
        <ol
          className="mchat-list"
          ref={listRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
            if (atBottom.current && unread) setUnread(0);
          }}
          data-testid="mchat-list"
          aria-live="polite"
        >
          {!taskId && (
            <li className="mchat-intro">
              <b>Beri tugas ke Leader</b>
              <p className="hint" style={{ margin: "4px 0 8px" }}>
                Leader memilih agen dari ruang {ws.name} dan hanya memakai bahan ruang ini.
              </p>
              {ws.exampleTasks.map((t, i) => (
                <button key={i} className="example" onClick={() => setText(t)}>{t}</button>
              ))}
            </li>
          )}
          {taskId && shown.length === 0 && <li className="empty">{filter === "semua" ? "Memuat percakapan…" : "Tidak ada pesan untuk filter ini."}</li>}
          {shown.map((m) => (
            <Card key={m.id} m={m} ws={ws} />
          ))}
          {running && (
            <li className="typing" data-testid="mchat-typing">
              <span className="dot pulse" style={{ background: "var(--accent)" }} /> Leader dan agen sedang bekerja…
            </li>
          )}
        </ol>
        {unread > 0 && (
          <button className="new-pill" onClick={() => toBottom(true)} data-testid="new-messages">
            Pesan baru ({unread}) ↓
          </button>
        )}
        {(error || sendErr) && <div className="err" style={{ padding: "0 12px 6px" }}>{sendErr ?? error}</div>}
        <form
          className="mchat-compose"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <select className="field" value={filter} onChange={(e) => setFilter(e.target.value as ChatFilter)} aria-label="Filter pesan" data-testid="mchat-filter">
            <option value="semua">Semua</option>
            <option value="saya">Saya & Leader</option>
            <option value="antaragen">Antaragen</option>
          </select>
          <input
            className="field"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => onComposerFocus(true)}
            onBlur={() => onComposerFocus(false)}
            placeholder={archived ? "Ruang diarsipkan" : running ? "Leader sedang bekerja…" : taskId ? "Tulis pesan…" : "Tulis brief…"}
            enterKeyHint="send"
            aria-label="Pesan untuk Leader"
            disabled={archived}
            data-testid="mchat-input"
          />
          <button className="btn primary" type="submit" disabled={!text.trim() || busy || running || archived} data-testid="mchat-send">
            Kirim
          </button>
        </form>
      </div>
    </div>
  );
}
