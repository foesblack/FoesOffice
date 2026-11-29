"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TaskEvent } from "@/lib/events";
import type { OfficeSnapshot } from "@/lib/office";
import type { Workspace } from "@/lib/types";
import Markdown from "../Markdown";
import { fmtTime, Icon, StatusChip } from "../ui";
import { AgentChatPanel, type ChatHighlight } from "./AgentChatPanel";
import type { OfficeController } from "./scene";

/** Pesan mana yang sedang dianimasikan untuk sebuah kejadian. */
function highlightFor(e: TaskEvent): ChatHighlight | null {
  const pos = e.payload.position ?? null;
  switch (e.type) {
    case "tugas_dimulai":
      return { runId: e.runId, kinds: ["brief"], stepPosition: null };
    case "rencana_siap":
      return { runId: e.runId, kinds: ["rencana"], stepPosition: null };
    case "serah_terima":
      return { runId: e.runId, kinds: ["bahan"], stepPosition: pos };
    case "langkah_mulai":
      return { runId: e.runId, kinds: ["instruksi", "bahan"], stepPosition: pos };
    case "langkah_selesai":
      return { runId: e.runId, kinds: ["hasil"], stepPosition: pos };
    case "langkah_gagal":
      return { runId: e.runId, kinds: ["gagal"], stepPosition: pos };
    case "laporan_siap":
      return { runId: e.runId, kinds: ["laporan"], stepPosition: null };
    case "butuh_info":
      return { runId: e.runId, kinds: ["pertanyaan"], stepPosition: null };
    default:
      return null;
  }
}

const LEADER_ID = "__leader__";

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "no-store" });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error ?? `Galat ${r.status}`);
  return d as T;
}

export function describeEvent(e: TaskEvent): string {
  const p = e.payload;
  switch (e.type) {
    case "tugas_dimulai":
      return `Anda → Leader: brief baru${p.mode === "demo" ? " (demo)" : ""}`;
    case "rencana_siap":
      return `Leader memilih: ${(p.steps ?? []).map((s) => s.name).join(" → ")}`;
    case "langkah_mulai":
      return `Leader → ${p.name}: mulai langkah ${p.position}`;
    case "langkah_selesai":
      return `${p.name} → Leader: hasil langkah ${p.position}`;
    case "serah_terima":
      return `Leader meneruskan hasil ${p.fromName} → ${p.name}`;
    case "langkah_gagal":
      return `${p.name}: langkah ${p.position} gagal`;
    case "coba_ulang":
      return `Coba ulang${p.position ? ` dari langkah ${p.position}` : ""}`;
    case "butuh_info":
      return "Leader butuh info dari Anda";
    case "tugas_gagal":
      return "Tugas perlu perhatian";
    case "laporan_siap":
      return "Leader menampilkan laporan";
  }
}

export function OfficeView({
  ws,
  pinnedTaskId,
  onOpenChat,
  onOpenActivity,
  onRunDemo,
  onBack,
  onMenu,
  onEventsSettled,
  replayFromEventId = null,
  onReplayConsumed,
  dark = false,
  embedded = false,
}: {
  ws: Workspace;
  pinnedTaskId: string | null;
  /** Diisi saat skenario Mode Demo baru dimulai: putar kejadian sejak id ini, bukan langsung status terkini. */
  replayFromEventId?: number | null;
  onReplayConsumed?: () => void;
  /** Tema gelap untuk ruangan Phaser (dibaca saat kantor dibuat). */
  dark?: boolean;
  /** Ditampilkan di cangkang HP: tanpa tombol menu/kembali sendiri. */
  embedded?: boolean;
  onOpenChat: (taskId: string) => void;
  onOpenActivity: (taskId: string) => void;
  onRunDemo: () => Promise<void>;
  onBack: () => void;
  onMenu: () => void;
  onEventsSettled: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const ctrlRef = useRef<OfficeController | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [snap, setSnap] = useState<OfficeSnapshot | null>(null);
  const [states, setStates] = useState<Record<string, string>>({});
  const [log, setLog] = useState<{ id: number; text: string; at: string }[]>([]);
  const [tapped, setTapped] = useState<string | null>(null);
  const [chatFilter, setChatFilter] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatCount, setChatCount] = useState(0);
  const [highlight, setHighlight] = useState<ChatHighlight | null>(null);
  const [followId, setFollowId] = useState<string | null>(pinnedTaskId);
  const selectActor = useCallback((id: string) => {
    setTapped(id);
    setChatFilter(id === LEADER_ID ? "leader" : id);
  }, []);
  const [demoBusy, setDemoBusy] = useState(false);
  const [playing, setPlaying] = useState(false);

  const followRef = useRef<string | null>(pinnedTaskId);
  const lastIdRef = useRef(0);
  const queueRef = useRef<TaskEvent[]>([]);
  const runningRef = useRef(false);
  const genRef = useRef(0);
  const replayRef = useRef<number | null>(replayFromEventId);
  const darkRef = useRef(dark);
  const settledRef = useRef(onEventsSettled);
  useEffect(() => {
    settledRef.current = onEventsSettled;
  }, [onEventsSettled]);

  const agentSig = ws.agents.map((a) => `${a.roleKey}:${a.name}`).join("|");

  // 1) Buat game Phaser sekali per komponen.
  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return;
    (async () => {
      try {
        const mod = await import("phaser");
        const P = ((mod as unknown as { default?: unknown }).default ?? mod) as typeof import("phaser");
        const { createOffice } = await import("./scene");
        const ctrl = await createOffice(P, host, {
          onTap: (id) => selectActor(id),
          onActorState: (id, label) => setStates((s) => (s[id] === label ? s : { ...s, [id]: label })),
        }, { dark: darkRef.current });
        if (cancelled) {
          ctrl.destroy();
          return;
        }
        ctrlRef.current = ctrl;
        // Kait uji: posisi avatar di kanvas.
        (window as unknown as { __kantor?: unknown }).__kantor = { actorScreen: (id: string) => ctrl.actorScreen(id) };
        setReady(true);
      } catch (e) {
        setFailed(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
      ctrlRef.current?.destroy();
      ctrlRef.current = null;
    };
  }, [selectActor]);

  const loadSnapshot = useCallback(async (taskId: string | null) => {
    const q = taskId ? `?taskId=${encodeURIComponent(taskId)}` : "";
    return getJson<OfficeSnapshot>(`/api/workspaces/${ws.id}/office${q}`);
  }, [ws.id]);

  // 2) Saat ruang/agen/tugas yang diikuti berubah: gambar ulang dan tampilkan status terkini (tanpa replay).
  useEffect(() => {
    if (!ready) return;
    const gen = ++genRef.current;
    followRef.current = pinnedTaskId;
    queueRef.current = [];
    let stop = false;
    (async () => {
      try {
        const s = await loadSnapshot(pinnedTaskId);
        if (stop || gen !== genRef.current) return;
        const ctrl = ctrlRef.current;
        if (!ctrl) return;
        ctrl.build(
          ws.agents.map((a) => ({ roleKey: a.roleKey, name: a.name })),
          ws.name,
        );
        const replay = replayRef.current;
        replayRef.current = null;
        if (replay !== null) onReplayConsumed?.();
        if (replay !== null) {
          // Mulai dari kantor yang tenang lalu putar kejadian skenario yang baru dimulai.
          ctrl.applySnapshot({ ...s, leader: { pose: "santai", note: null }, agents: s.agents.map((a) => ({ ...a, pose: "santai" })) });
          lastIdRef.current = replay;
          setLog([]);
        } else {
          ctrl.applySnapshot(s);
          lastIdRef.current = s.lastEventId;
          setLog(s.recent.map((e) => ({ id: e.id, text: describeEvent(e), at: e.createdAt })));
        }
        setSnap(s);
        if (!pinnedTaskId) followRef.current = s.focus?.taskId ?? null;
        setFollowId(followRef.current);
      } catch (e) {
        setFailed(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      stop = true;
    };
    // agentSig sengaja dipakai agar kantor digambar ulang saat daftar agen diedit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, ws.id, agentSig, pinnedTaskId, loadSnapshot]);

  // 3) Antrean animasi: kejadian diputar berurutan. Jika tertinggal, animasi dipercepat.
  const pump = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setPlaying(true);
    const gen = genRef.current;
    while (queueRef.current.length && gen === genRef.current) {
      const e = queueRef.current.shift()!;
      ctrlRef.current?.setSpeed(queueRef.current.length > 4 ? 3 : queueRef.current.length > 1 ? 1.6 : 1);
      setLog((l) => [...l, { id: e.id, text: describeEvent(e), at: e.createdAt }].slice(-8));
      setHighlight(highlightFor(e));
      await ctrlRef.current?.playEvent(e);
    }
    runningRef.current = false;
    setPlaying(false);
    if (gen === genRef.current) {
      try {
        setSnap(await loadSnapshot(followRef.current));
      } catch {
        /* abaikan, polling berikutnya akan mencoba lagi */
      }
      settledRef.current();
    }
  }, [loadSnapshot]);

  // 4) Polling kejadian backend. Hanya membaca, tidak pernah memulai pekerjaan.
  useEffect(() => {
    if (!ready || !snap) return;
    let alive = true;
    const tick = async () => {
      try {
        const r = await getJson<{ events: TaskEvent[]; lastEventId: number }>(
          `/api/workspaces/${ws.id}/events?after=${lastIdRef.current}`,
        );
        if (!alive) return;
        for (const e of r.events) {
          lastIdRef.current = Math.max(lastIdRef.current, e.id);
          if (pinnedTaskId) {
            if (e.taskId !== pinnedTaskId) continue;
          } else if (e.taskId !== followRef.current) {
            // Mengikuti tugas terbaru: pindah fokus hanya saat tugas lain dimulai.
            if (e.type !== "tugas_dimulai") continue;
            followRef.current = e.taskId;
            setFollowId(e.taskId);
          }
          queueRef.current.push(e);
        }
        if (queueRef.current.length) void pump();
      } catch {
        /* jaringan putus sesaat */
      }
    };
    const t = setInterval(tick, 900);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [ready, snap, ws.id, pinnedTaskId, pump]);

  const focus = snap?.focus ?? null;
  const tappedAgent = tapped && tapped !== LEADER_ID ? snap?.agents.find((a) => a.roleKey === tapped) : null;
  const isDemoRun = focus?.mode === "demo";

  async function runDemo() {
    setDemoBusy(true);
    try {
      await onRunDemo();
    } finally {
      setDemoBusy(false);
    }
  }

  return (
    <>
      <div className="bar">
        {!embedded && (
          <>
            <button className="round mobile-only" onClick={onMenu} aria-label="Buka daftar ruang">{Icon.menu}</button>
            <button className="round back-desktop" style={{ display: "none" }} onClick={onBack} aria-label="Kembali ke daftar tugas">
              {Icon.back}
            </button>
          </>
        )}
        <div className="grow">
          <h1>Kantor Virtual</h1>
          <div className="sub">
            {ws.name} · {focus ? `mengikuti: ${focus.title}` : "belum ada tugas"}
          </div>
        </div>
        <button className="btn small primary" onClick={runDemo} disabled={demoBusy} data-testid="run-office-demo" title="Skenario demo tanpa API key">
          ▶ <span className="hide-mobile">Mode Demo</span>
          <span className="mobile-only">Demo</span>
        </button>
      </div>

      <div className="office-wrap">
        <div className="office-stage">
          <div ref={hostRef} className="office-canvas" data-testid="office-canvas" />
          <div className="office-hud">
            {focus && <StatusChip status={focus.status} />}
            {focus?.mode && (
              <span className={`mode ${focus.mode}`} data-testid="office-mode">
                {focus.scenario === "kantor" ? "MODE DEMO" : focus.mode === "demo" ? "DEMO" : "LIVE"}
              </span>
            )}
            {playing && <span className="chip"><span className="dot pulse" style={{ background: "var(--accent)" }} /> animasi</span>}
          </div>
          {!ready && !failed && <div className="office-loading">Menyiapkan kantor…</div>}
          {failed && <div className="office-loading err">Kantor gagal dimuat: {failed}</div>}

          {tapped && snap && (
            <div className="office-card card" role="dialog" aria-label="Detail avatar" data-testid="office-card">
              <div className="row between">
                <h3 style={{ margin: 0 }}>{tapped === LEADER_ID ? "Leader" : tappedAgent?.name ?? tapped}</h3>
                <button className="round" style={{ width: 34, height: 34 }} onClick={() => setTapped(null)} aria-label="Tutup">{Icon.close}</button>
              </div>
              <div className="row" style={{ margin: "6px 0 10px", gap: 6 }}>
                <span className="chip">{states[tapped] ?? "—"}</span>
                {isDemoRun && <span className="mode demo">DEMO</span>}
                {tappedAgent?.position && <span className="hint">langkah {tappedAgent.position}</span>}
              </div>
              <div className="office-card-body">
                {tapped === LEADER_ID ? (
                  focus?.finalResult && focus.status !== "berjalan" ? (
                    <>
                      <Markdown text={focus.finalResult} />
                      {focus.openIssues.length > 0 && (
                        <div className="issues"><b>Belum selesai</b><ul>{focus.openIssues.map((i, k) => <li key={k}>{i}</li>)}</ul></div>
                      )}
                    </>
                  ) : focus?.question ? (
                    <Markdown text={focus.question} />
                  ) : (
                    <p className="hint">{snap.leader.note ?? "Belum ada laporan. Beri tugas lewat chat Leader."}</p>
                  )
                ) : tappedAgent?.output ? (
                  <Markdown text={tappedAgent.output} />
                ) : tappedAgent?.error ? (
                  <p className="err">{tappedAgent.error}</p>
                ) : (
                  <p className="hint">{tappedAgent?.description || "Belum ada hasil di tugas ini."}</p>
                )}
              </div>
              {focus && (
                <div className="row" style={{ marginTop: 12 }}>
                  <button
                    className="btn small"
                    onClick={() => {
                      setChatOpen(true);
                      setTapped(null);
                    }}
                    data-testid="card-open-agent-chat"
                  >
                    Percakapan Agen
                  </button>
                  <button className="btn small" onClick={() => onOpenChat(focus.taskId)}>Buka chat Leader</button>
                  <button className="btn small" onClick={() => onOpenActivity(focus.taskId)}>Aktivitas Agen</button>
                </div>
              )}
            </div>
          )}
        </div>

        <aside className="office-side">
          <div className="office-left">
            <button className="btn primary mobile-only" onClick={() => setChatOpen(true)} data-testid="open-agent-chat">
              Percakapan Agen ({chatCount})
            </button>
            <section>
              <div className="section-label">Tim · ketuk avatar untuk hasil & filter pesan</div>
              <ul className="crew" data-testid="office-crew">
                <li>
                  <button onClick={() => selectActor(LEADER_ID)} data-testid="actor-leader" data-state={states[LEADER_ID] ?? ""} aria-pressed={chatFilter === "leader"}>
                    <span className="tag leader">Leader</span>
                    <span>{states[LEADER_ID] ?? "—"}</span>
                  </button>
                </li>
                {ws.agents.map((a) => (
                  <li key={a.roleKey}>
                    <button onClick={() => selectActor(a.roleKey)} data-testid={`actor-${a.roleKey}`} data-state={states[a.roleKey] ?? ""} aria-pressed={chatFilter === a.roleKey}>
                      <span className="tag" style={{ background: "var(--ink-2)", color: "var(--bg)" }}>{a.name}</span>
                      <span>{states[a.roleKey] ?? "—"}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <div className="section-label">Kejadian dari backend</div>
              <ol className="evlog" data-testid="office-log">
                {log.length === 0 && <li className="hint">Belum ada kejadian.</li>}
                {log.map((l) => (
                  <li key={l.id}><span className="hint">{fmtTime(l.at)}</span> {l.text}</li>
                ))}
              </ol>
            </section>
            <section className="actions">
              {focus && (
                <>
                  <button className="btn small" onClick={() => onOpenChat(focus.taskId)} data-testid="office-open-chat">Buka chat Leader</button>
                  <button className="btn small" onClick={() => onOpenActivity(focus.taskId)} data-testid="office-open-activity">Aktivitas Agen</button>
                </>
              )}
              <p className="hint" style={{ margin: 0 }}>
                Membuka kantor tidak memulai pekerjaan. Animasi mengikuti kejadian dari backend; ▶ Mode Demo memakai data simulasi tanpa API key.
              </p>
            </section>
          </div>
          {chatOpen && <div className="scrim chat-scrim" onClick={() => setChatOpen(false)} />}
          <div className="chat-wrap" data-open={chatOpen}>
            <AgentChatPanel
              taskId={followId}
              agents={ws.agents}
              filter={chatFilter}
              filterName={chatFilter === "leader" ? "Leader" : ws.agents.find((a) => a.roleKey === chatFilter)?.name ?? null}
              onClearFilter={() => setChatFilter(null)}
              highlight={highlight}
              onClose={() => setChatOpen(false)}
              onCount={setChatCount}
            />
          </div>
        </aside>
      </div>
    </>
  );
}
