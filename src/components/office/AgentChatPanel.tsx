"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { AgentMessage, AgentMessageKind } from "@/lib/agentMessages";
import type { AgentRole } from "@/lib/types";
import Markdown from "../Markdown";
import { useAgentMessages } from "../useAgentMessages";
import { agentColor, fmtTime, Icon } from "../ui";

export interface ChatHighlight {
  runId: string;
  kinds: AgentMessageKind[];
  stepPosition: number | null;
}

const KIND_LABEL: Record<AgentMessageKind, string> = {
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

function Party({ id, name, agents }: { id: string; name: string; agents: AgentRole[] }) {
  if (id === "leader") return <span className="tag leader">{name}</span>;
  if (id === "user") return <span className="tag user">{name}</span>;
  if (id === "tim") return <span className="tag" style={{ background: "var(--muted)", color: "var(--bg)" }}>{name}</span>;
  const idx = agents.findIndex((a) => a.roleKey === id);
  return <span className="tag" style={{ background: agentColor(idx < 0 ? 4 : idx).tag }}>{name}</span>;
}

function Item({ m, agents, highlighted }: { m: AgentMessage; agents: AgentRole[]; highlighted: boolean }) {
  const ref = useRef<HTMLLIElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (highlighted) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [highlighted]);
  const hasBody = !m.isStatus && (m.content || m.material);
  return (
    <li
      ref={ref}
      className={`amsg ${m.isStatus ? "status" : ""} ${highlighted ? "hl" : ""}`}
      data-testid="agent-msg"
      data-kind={m.kind}
      data-from={m.sender.id}
      data-to={m.recipient.id}
      data-step={m.stepPosition ?? ""}
      data-highlight={highlighted ? "true" : "false"}
    >
      <div className="amsg-head">
        <Party {...m.sender} agents={agents} />
        <span className="arrow">→</span>
        <Party {...m.recipient} agents={agents} />
        <span className={`chip k-${m.kind}`}>{KIND_LABEL[m.kind]}</span>
        {m.mode === "demo" && <span className="mode demo" data-testid="msg-demo">Demo</span>}
        <span className="amsg-time">{fmtTime(m.createdAt)}</span>
      </div>
      <div className="amsg-sum">
        {m.kind === "bahan" && m.materialFrom ? `Meneruskan hasil ${m.materialFrom}. ` : ""}
        {m.summary}
      </div>
      {m.derived && <div className="hint" style={{ fontSize: 11.5 }}>Diturunkan dari data langkah (sebelum pesan dicatat)</div>}
      {hasBody && (
        <>
          <button className="link amsg-toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open} data-testid="msg-toggle">
            {open ? "Tutup isi" : "Buka isi"}
          </button>
          {open && (
            <div className="amsg-body" data-testid="msg-body">
              {m.content && (
                <>
                  {m.kind === "bahan" && <div className="amsg-sec">Instruksi</div>}
                  <Markdown text={m.content} />
                </>
              )}
              {m.material && (
                <>
                  <div className="amsg-sec">Bahan yang diteruskan dari {m.materialFrom ?? "langkah sebelumnya"}</div>
                  <pre className="amsg-material" data-testid="msg-material">{m.material}</pre>
                </>
              )}
            </div>
          )}
        </>
      )}
    </li>
  );
}

export function AgentChatPanel({
  taskId,
  agents,
  filter,
  filterName,
  onClearFilter,
  highlight,
  onClose,
  onCount,
}: {
  taskId: string | null;
  agents: AgentRole[];
  filter: string | null; // "leader" atau roleKey
  filterName: string | null;
  onClearFilter: () => void;
  highlight: ChatHighlight | null;
  onClose?: () => void;
  onCount?: (n: number) => void;
}) {
  const { messages, error } = useAgentMessages(taskId);
  const shown = useMemo(
    () => (filter ? messages.filter((m) => m.sender.id === filter || m.recipient.id === filter) : messages),
    [messages, filter],
  );
  useEffect(() => onCount?.(messages.length), [messages.length, onCount]);

  // Pesan yang sedang dianimasikan: yang terakhir cocok dengan kejadian.
  const hlId = useMemo(() => {
    if (!highlight) return null;
    const cand = messages.filter(
      (m) => m.runId === highlight.runId && highlight.kinds.includes(m.kind) && (highlight.stepPosition === null || m.stepPosition === highlight.stepPosition),
    );
    return cand[cand.length - 1]?.id ?? null;
  }, [highlight, messages]);

  return (
    <section className="achat" aria-label="Percakapan Agen" data-testid="agent-chat">
      <div className="achat-head">
        <div style={{ flex: 1 }}>
          <b>Percakapan Agen</b>
          <div className="hint" style={{ fontSize: 12 }}>Instruksi dan hasil yang benar-benar dikirim, urut waktu</div>
        </div>
        {onClose && (
          <button className="round" style={{ width: 36, height: 36 }} onClick={onClose} aria-label="Tutup percakapan">{Icon.close}</button>
        )}
      </div>
      {filter && (
        <div className="achat-filter" data-testid="chat-filter">
          Pesan dari/ke <b>{filterName ?? filter}</b>
          <button className="link" onClick={onClearFilter} data-testid="chat-filter-clear">Tampilkan semua</button>
        </div>
      )}
      <ol className="achat-list">
        {!taskId && <li className="empty">Belum ada tugas di ruang ini.</li>}
        {taskId && shown.length === 0 && <li className="empty">{filter ? "Belum ada pesan untuk avatar ini." : "Belum ada pesan."}</li>}
        {shown.map((m) => (
          <Item key={m.id} m={m} agents={agents} highlighted={m.id === hlId} />
        ))}
      </ol>
      {error && <div className="err" style={{ padding: "0 12px 8px" }}>{error}</div>}
    </section>
  );
}
