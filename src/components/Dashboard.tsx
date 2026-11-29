"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { TaskDetail, TaskSummary, Workspace, WorkspaceSummary } from "@/lib/types";
import { api } from "./api";
import { ActivityPanel } from "./ActivityPanel";
import { CreateWorkspaceModal } from "./CreateWorkspaceModal";
import { SettingsModal, type SettingsTab } from "./SettingsModal";
import { Avatar } from "./Avatar";
import { MobileChat } from "./mobile/MobileChat";
import { MoreMenu, type MenuItem } from "./MoreMenu";
import { OfficeView } from "./office/OfficeView";
import { useTheme } from "./theme";
import { TaskView, NewTaskView } from "./TaskView";
import { agentColor, fmtTime, Icon, StatusChip } from "./ui";

type Tab = "ruang" | "chat" | "kantor" | "tugas";
const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: "ruang", label: "Ruang", icon: Icon.home },
  { id: "chat", label: "Chat", icon: Icon.chat },
  { id: "kantor", label: "Kantor", icon: Icon.office },
  { id: "tugas", label: "Tugas", icon: Icon.tasks },
];
const MOBILE_QUERY = "(max-width: 760px)";

function subscribeMobile(cb: () => void) {
  const mq = window.matchMedia(MOBILE_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function readUrl(): { ruang: string | null; tugas: string | null; tab: Tab } {
  if (typeof window === "undefined") return { ruang: null, tugas: null, tab: "chat" };
  const p = new URLSearchParams(window.location.search);
  const t = p.get("tampilan");
  return { ruang: p.get("ruang"), tugas: p.get("tugas"), tab: t === "kantor" || t === "tugas" || t === "ruang" ? t : "chat" };
}

function writeUrl(ruang: string | null, tugas: string | null, tab: Tab) {
  const p = new URLSearchParams();
  if (ruang) p.set("ruang", ruang);
  if (tugas) p.set("tugas", tugas);
  if (tab !== "chat") p.set("tampilan", tab);
  const q = p.toString();
  window.history.replaceState(null, "", q ? `?${q}` : window.location.pathname);
}

export default function Dashboard() {
  const [mode, setMode] = useState<"demo" | "live" | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [wsId, setWsId] = useState<string | null>(null);
  const [ws, setWs] = useState<Workspace | null>(null);
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [task, setTask] = useState<TaskDetail | null>(null);
  const [loaded, setLoaded] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const [showActivity, setShowActivity] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [composing, setComposing] = useState(false);
  // Satu status tampilan untuk desktop & HP. Desktop hanya membedakan Kantor vs Chat & tugas.
  const [tab, setTab] = useState<Tab>("chat");
  const office = tab === "kantor";
  const setOffice = useCallback((on: boolean) => setTab(on ? "kantor" : "chat"), []);
  // null di server → tampilkan "Memuat…" lalu pilih tata letak HP/desktop di browser (tanpa selisih hidrasi).
  const mobileSnap = useSyncExternalStore(subscribeMobile, () => window.matchMedia(MOBILE_QUERY).matches, () => null);
  const mounted = mobileSnap !== null;
  const isMobile = mobileSnap === true;
  const [online, setOnline] = useState(true);
  const [kbOpen, setKbOpen] = useState(false);
  const autoPick = useRef<string | null>(null);
  const theme = useTheme();
  const [officeMount, setOfficeMount] = useState<{ n: number; replayFrom: number | null }>({ n: 0, replayFrom: null });
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }, []);

  const refreshWorkspaces = useCallback(async () => {
    const list = await api.workspaces();
    setWorkspaces(list);
    return list;
  }, []);

  const refreshWs = useCallback(async (id: string) => {
    const [w, t] = await Promise.all([api.workspace(id), api.tasks(id)]);
    setWs(w);
    setTasks(t);
  }, []);

  const refreshTask = useCallback(async (id: string) => {
    const t = await api.task(id);
    setTask(t);
    return t;
  }, []);

  // Muat awal + pulihkan pilihan dari URL (bertahan setelah reload).
  useEffect(() => {
    (async () => {
      try {
        const [st, list] = await Promise.all([api.status(), refreshWorkspaces()]);
        setMode(st.mode);
        const { ruang, tugas, tab: t } = readUrl();
        setTab(t);
        const first = list.find((w) => w.id === ruang) ?? list.find((w) => !w.archivedAt) ?? null;
        if (first) {
          setWsId(first.id);
          if (tugas && first.id === ruang) setTaskId(tugas);
          else if (window.matchMedia(MOBILE_QUERY).matches) autoPick.current = first.id;
        }
      } catch (e) {
        notify(e instanceof Error ? e.message : String(e));
      } finally {
        setLoaded(true);
      }
    })();
  }, [refreshWorkspaces, notify]);

  useEffect(() => {
    if (!loaded) return;
    writeUrl(wsId, taskId, tab);
  }, [wsId, taskId, tab, loaded]);

  // Status koneksi ke backend.
  useEffect(() => {
    let alive = true;
    const ping = async () => {
      try {
        const st = await api.status();
        if (alive) {
          setOnline(true);
          setMode(st.mode);
        }
      } catch {
        if (alive) setOnline(false);
      }
    };
    const off = () => setOnline(false);
    window.addEventListener("online", ping);
    window.addEventListener("offline", off);
    const t = setInterval(ping, 8000);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener("online", ping);
      window.removeEventListener("offline", off);
    };
  }, []);

  // Tinggi area yang benar-benar terlihat (keyboard HP mengecilkannya), dipakai cangkang HP.
  useEffect(() => {
    if (!isMobile || !window.visualViewport) return;
    const vv = window.visualViewport;
    const r = document.documentElement;
    const apply = () => {
      r.style.setProperty("--vv-h", `${Math.round(vv.height)}px`);
      r.style.setProperty("--vv-top", `${Math.round(vv.offsetTop)}px`);
    };
    apply();
    vv.addEventListener("resize", apply);
    vv.addEventListener("scroll", apply);
    return () => {
      vv.removeEventListener("resize", apply);
      vv.removeEventListener("scroll", apply);
      r.style.removeProperty("--vv-h");
      r.style.removeProperty("--vv-top");
    };
  }, [isMobile]);

  useEffect(() => {
    if (!wsId) return;
    let cancelled = false;
    Promise.all([api.workspace(wsId), api.tasks(wsId)])
      .then(([w, t]) => {
        if (cancelled) return;
        setWs(w);
        setTasks(t);
        // Di HP, membuka ruang langsung menampilkan tugas terakhirnya di Chat.
        if (autoPick.current === wsId) {
          autoPick.current = null;
          if (t[0]) setTaskId(t[0].id);
        }
      })
      .catch((e) => notify(e.message));
    return () => {
      cancelled = true;
    };
  }, [wsId, notify]);

  useEffect(() => {
    if (!taskId) return;
    let cancelled = false;
    api
      .task(taskId)
      .then((t) => {
        if (!cancelled) setTask(t);
      })
      .catch((e) => {
        if (cancelled) return;
        notify(e.message);
        setTaskId(null);
      });
    return () => {
      cancelled = true;
    };
  }, [taskId, notify]);

  // Tampilkan detail hanya bila cocok dengan tugas yang dipilih (hindari data basi saat berpindah).
  const currentTask = task && task.id === taskId ? task : null;

  // Polling selama Leader/agen bekerja.
  const running = currentTask?.status === "berjalan";
  useEffect(() => {
    if (!running || !taskId || !wsId) return;
    const t = setInterval(async () => {
      try {
        const d = await refreshTask(taskId);
        if (d.status !== "berjalan") {
          refreshWs(wsId);
          refreshWorkspaces();
        }
      } catch {
        /* coba lagi di putaran berikutnya */
      }
    }, 900);
    return () => clearInterval(t);
  }, [running, taskId, wsId, refreshTask, refreshWs, refreshWorkspaces]);

  // Esc menutup panel/modal yang terbuka.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setShowActivity(false);
      setSettingsTab(null);
      setShowCreate(false);
      setSidebarOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const active = useMemo(() => workspaces.filter((w) => !w.archivedAt), [workspaces]);
  const archived = useMemo(() => workspaces.filter((w) => w.archivedAt), [workspaces]);

  function openWorkspace(id: string) {
    if (isMobile) {
      autoPick.current = id;
      setTab("chat");
    }
    setWsId(id);
    setTaskId(null);
    setTask(null);
    setComposing(false);
    setShowActivity(false);
    setSidebarOpen(false);
  }

  async function handleCreated(w: Workspace) {
    setShowCreate(false);
    await refreshWorkspaces();
    openWorkspace(w.id);
    notify(`Ruang “${w.name}” dibuat.`);
  }

  async function handleStartTask(message: string) {
    if (!wsId) return;
    const r = await api.startTask(wsId, message);
    await Promise.all([refreshWs(wsId), refreshWorkspaces()]);
    setComposing(false);
    setTaskId(r.taskId);
  }

  async function handleSend(message: string) {
    if (!taskId || !wsId) return;
    await api.sendMessage(taskId, message);
    await Promise.all([refreshTask(taskId), refreshWs(wsId)]);
  }

  async function handleRetry(runId: string, fromPosition?: number) {
    if (!taskId || !wsId) return;
    try {
      await api.retry(taskId, runId, fromPosition);
      await Promise.all([refreshTask(taskId), refreshWs(wsId)]);
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    }
  }

  async function handleWsSaved(w: Workspace, message?: string) {
    setWs(w);
    await refreshWorkspaces();
    if (message) notify(message);
  }

  const wsIndex = workspaces.findIndex((w) => w.id === wsId);
  const view = office || taskId || composing || (ws && tasks.length === 0) ? "task" : "tasks";

  async function handleRunDemo() {
    try {
      const r = await api.runOfficeDemo();
      await refreshWorkspaces();
      if (r.workspaceId === wsId) await refreshWs(r.workspaceId);
      setWsId(r.workspaceId);
      // Tugas demo menjadi tugas aktif, jadi pindah Kantor ↔ Chat tetap pada tugas yang sama.
      setTaskId(r.taskId);
      setComposing(false);
      setShowActivity(false);
      setOffice(true);
      setOfficeMount((m) => ({ n: m.n + 1, replayFrom: r.startEventId }));
      notify(r.reused ? "Skenario Mode Demo masih berjalan." : "Skenario Mode Demo dimulai (tanpa API key).");
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    }
  }

  const officeSettled = useCallback(() => {
    if (wsId) refreshWs(wsId).catch(() => {});
    refreshWorkspaces().catch(() => {});
  }, [wsId, refreshWs, refreshWorkspaces]);

  const menuItems: MenuItem[] = [
    { label: "Pengaturan ruang", onClick: () => setSettingsTab("umum"), testId: "ws-settings", disabled: !ws },
    { label: "Aktivitas Agen", onClick: () => setShowActivity(true), testId: "menu-activity", disabled: !currentTask },
    { label: "+ Ruang Kerja", onClick: () => setShowCreate(true), testId: "menu-add-workspace" },
  ];

  const overlays = (
    <>
      {showActivity && currentTask && ws && (
        <ActivityPanel task={currentTask} ws={ws} onClose={() => setShowActivity(false)} onRetry={handleRetry} />
      )}
      {showCreate && <CreateWorkspaceModal onClose={() => setShowCreate(false)} onCreated={handleCreated} />}
      {settingsTab && ws && (
        <SettingsModal
          key={ws.id}
          ws={ws}
          initialTab={settingsTab}
          onClose={() => setSettingsTab(null)}
          onSaved={handleWsSaved}
          onError={notify}
        />
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );

  if (!mounted) return <div className="boot">Memuat…</div>;

  if (isMobile) {
    return (
      <div className="mshell" data-kb={kbOpen ? "1" : "0"} data-tab={tab}>
        <header className="mhead">
          <Avatar who="leader" size={46} label="Leader" />
          <div className="mhead-mid">
            <b data-testid="ws-title">{ws?.name ?? (loaded ? "Pilih ruang" : "Memuat…")}</b>
            <span className="conn" data-testid="conn" data-online={online}>
              <span className={`dot ${online ? "green" : "red"}`} /> {online ? "Terhubung" : "Terputus"}
              {mode && <span className={`mode ${mode}`}>{mode === "demo" ? "DEMO" : "LIVE"}</span>}
            </span>
          </div>
          <MoreMenu items={menuItems} theme={theme.pref} onTheme={theme.setPref} />
        </header>

        <main className="mbody">
          {tab === "ruang" && (
            <div className="mpage" data-testid="page-ruang">
              <div className="mpage-top">
                <h2>Ruang Kerja</h2>
                <button className="btn primary small" onClick={() => setShowCreate(true)} data-testid="add-workspace">+ Ruang Kerja</button>
              </div>
              <nav className="ws-list">
                {active.length === 0 && loaded && <div className="empty">Belum ada ruang. Buat dari template atau kosong.</div>}
                {active.map((w) => {
                  const c = agentColor(workspaces.indexOf(w));
                  return (
                    <button key={w.id} className="ws-item" aria-current={w.id === wsId} onClick={() => openWorkspace(w.id)}>
                      <span className="ws-avatar" style={{ background: c.bg, borderColor: c.border, color: c.tag }}>{w.name.slice(0, 1).toUpperCase()}</span>
                      <span className="name">{w.name}</span>
                      {w.runningCount > 0 && <span className="dot green pulse" title="Ada tugas berjalan" />}
                      <span className="count">{w.taskCount}</span>
                    </button>
                  );
                })}
              </nav>
              {archived.length > 0 && (
                <>
                  <div className="section-label" style={{ marginTop: 14 }}>Arsip ({archived.length})</div>
                  <nav className="ws-list">
                    {archived.map((w) => (
                      <button key={w.id} className="ws-item" aria-current={w.id === wsId} onClick={() => openWorkspace(w.id)} style={{ opacity: 0.75 }}>
                        <span className="ws-avatar" style={{ background: "var(--card-2)", borderColor: "var(--line)" }}>{w.name.slice(0, 1).toUpperCase()}</span>
                        <span className="name">{w.name}</span>
                        <span className="count">{w.taskCount}</span>
                      </button>
                    ))}
                  </nav>
                </>
              )}
              <p className="hint">Pengiriman entry Make.fun dan publikasi YouTube tetap Anda lakukan sendiri.</p>
            </div>
          )}

          {tab === "tugas" && ws && (
            <div className="mpage" data-testid="page-tugas">
              <div className="mpage-top">
                <h2>Tugas</h2>
                <button
                  className="btn primary small"
                  onClick={() => {
                    setTaskId(null);
                    setTab("chat");
                  }}
                  disabled={!!ws.archivedAt}
                  data-testid="new-task"
                >
                  + Tugas baru
                </button>
              </div>
              <div className="task-list" style={{ padding: 0 }} data-testid="task-list">
                {tasks.length === 0 && <div className="empty">Belum ada tugas di ruang ini.</div>}
                {tasks.map((t) => (
                  <button
                    key={t.id}
                    className="task-item"
                    aria-current={t.id === taskId}
                    onClick={() => {
                      setTaskId(t.id);
                      setTab("chat");
                    }}
                  >
                    <span className="t">{t.title}</span>
                    <span className="meta">
                      <StatusChip status={t.status} />
                      <span>{fmtTime(t.updatedAt)}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === "chat" && ws && (
            <MobileChat
              key={ws.id}
              ws={ws}
              taskId={taskId}
              task={currentTask}
              onSend={async (text) => {
                if (taskId) await handleSend(text);
                else await handleStartTask(text);
              }}
              onNewTask={() => setTaskId(null)}
              onComposerFocus={setKbOpen}
            />
          )}

          {tab === "kantor" && ws && (
            <OfficeView
              key={`${ws.id}:${officeMount.n}:${theme.resolved}`}
              ws={ws}
              dark={theme.resolved === "dark"}
              embedded
              pinnedTaskId={taskId}
              replayFromEventId={officeMount.replayFrom}
              onReplayConsumed={() => setOfficeMount((m) => ({ ...m, replayFrom: null }))}
              onOpenChat={(id) => {
                setTaskId(id);
                setTab("chat");
              }}
              onOpenActivity={(id) => {
                setTaskId(id);
                setShowActivity(true);
              }}
              onRunDemo={handleRunDemo}
              onBack={() => setTab("chat")}
              onMenu={() => setTab("ruang")}
              onEventsSettled={officeSettled}
            />
          )}

          {!ws && tab !== "ruang" && loaded && (
            <div className="empty" style={{ margin: "auto" }}>
              <p>Belum ada ruang yang dipilih.</p>
              <button className="btn primary" onClick={() => setTab("ruang")}>Pilih atau buat ruang</button>
            </div>
          )}
        </main>

        <nav className="mnav" aria-label="Navigasi utama">
          {TABS.map((t) => (
            <button key={t.id} aria-current={tab === t.id ? "page" : undefined} onClick={() => setTab(t.id)} data-testid={`tab-${t.id}`}>
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
        {overlays}
      </div>
    );
  }

  return (
    <div className="app" data-view={view}>
      {sidebarOpen && <div className="scrim mobile-only" onClick={() => setSidebarOpen(false)} />}
      <aside className="sidebar" data-open={sidebarOpen} aria-label="Ruang kerja">
        <div className="brand">
          <div className="brand-mark">AI</div>
          <div style={{ flex: 1 }}>
            <b>Foes Office</b>
            <span className="hint">Kontak utama: Leader</span>
          </div>
          {mode && (
            <span className={`mode ${mode}`} title={mode === "demo" ? "Tanpa API key — hasil simulasi berlabel DEMO" : "Eksekusi nyata dengan Claude"}>
              {mode === "demo" ? "DEMO" : "LIVE"}
            </span>
          )}
        </div>

        <button className="btn primary block" onClick={() => setShowCreate(true)} data-testid="add-workspace">
          + Ruang Kerja
        </button>

        <div className="section-label">Ruang aktif ({active.length})</div>
        <nav className="ws-list">
          {active.length === 0 && loaded && <div className="hint" style={{ padding: "4px 8px" }}>Belum ada ruang. Buat dari template atau kosong.</div>}
          {active.map((w) => {
            const c = agentColor(workspaces.indexOf(w));
            return (
              <button key={w.id} className="ws-item" aria-current={w.id === wsId} onClick={() => openWorkspace(w.id)}>
                <span className="ws-avatar" style={{ background: c.bg, borderColor: c.border, color: c.tag }}>
                  {w.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="name">{w.name}</span>
                {w.runningCount > 0 && <span className="dot green pulse" title="Ada tugas berjalan" />}
                <span className="count">{w.taskCount}</span>
              </button>
            );
          })}
        </nav>

        {archived.length > 0 && (
          <>
            <button className="section-label link" style={{ textAlign: "left", textDecoration: "none" }} onClick={() => setShowArchived((v) => !v)}>
              {showArchived ? "▾" : "▸"} Arsip ({archived.length})
            </button>
            {showArchived && (
              <nav className="ws-list">
                {archived.map((w) => (
                  <button key={w.id} className="ws-item" aria-current={w.id === wsId} onClick={() => openWorkspace(w.id)} style={{ opacity: 0.75 }}>
                    <span className="ws-avatar" style={{ background: "var(--card-2)", borderColor: "var(--line)" }}>
                      {w.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="name">{w.name}</span>
                    <span className="count">{w.taskCount}</span>
                  </button>
                ))}
              </nav>
            )}
          </>
        )}
        <div style={{ flex: 1 }} />
        <p className="hint" style={{ margin: 0 }}>
          Pengiriman entry Make.fun dan publikasi YouTube tetap Anda lakukan sendiri. Leader hanya menyiapkan draf.
        </p>
      </aside>

      {/* Kolom daftar tugas */}
      <section className="column" aria-label="Daftar tugas">
        <div className="bar">
          <button className="round mobile-only" onClick={() => setSidebarOpen(true)} aria-label="Buka daftar ruang">
            {Icon.menu}
          </button>
          <div className="grow">
            <h2 data-testid="ws-title">{ws?.name ?? (loaded ? "Pilih ruang" : "Memuat…")}</h2>
            {ws && <div className="sub">{ws.purpose || "Atur tujuan ruang di Pengaturan"}</div>}
          </div>
          {ws && <MoreMenu items={menuItems} theme={theme.pref} onTheme={theme.setPref} />}
        </div>
        {ws && (
          <div style={{ padding: "12px 12px 0" }} className="stack">
            {ws.archivedAt && (
              <div className="notice">
                Ruang ini diarsipkan {fmtTime(ws.archivedAt)}. Riwayat tetap bisa dibaca.{" "}
                <button className="link" onClick={() => setSettingsTab("umum")}>Pulihkan</button>
              </div>
            )}
            <div className="row">
              <button className="btn block" onClick={() => { setTaskId(null); setComposing(true); }} disabled={!!ws.archivedAt} data-testid="new-task">
                + Tugas baru
              </button>
            </div>
            <div className="seg" role="group" aria-label="Tampilan">
              <button aria-pressed={!office} onClick={() => setOffice(false)} data-testid="view-tasks">Chat & tugas</button>
              <button aria-pressed={office} onClick={() => setOffice(true)} data-testid="view-office">Kantor</button>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <button className="chip" onClick={() => setSettingsTab("bahan")} data-testid="open-materials">
                Bahan: {ws.materials.length}
              </button>
              <button className="chip" onClick={() => setSettingsTab("agen")}>Agen: {ws.agents.length}</button>
            </div>
          </div>
        )}
        <div className="scroll">
          <div className="task-list" data-testid="task-list">
            {ws && tasks.length === 0 && <div className="empty">Belum ada tugas. Tulis brief untuk Leader.</div>}
            {tasks.map((t) => (
              <button key={t.id} className="task-item" aria-current={t.id === taskId} onClick={() => { setTaskId(t.id); setComposing(false); }}>
                <span className="t">{t.title}</span>
                <span className="meta">
                  <StatusChip status={t.status} />
                  <span>{fmtTime(t.updatedAt)}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Panel utama */}
      <main className="main">
        {!ws && loaded && (
          <div className="empty" style={{ margin: "auto" }}>
            <p>Belum ada ruang yang dipilih.</p>
            <button className="btn primary" onClick={() => setShowCreate(true)}>+ Ruang Kerja</button>
          </div>
        )}
        {ws && office && (
          <OfficeView
            key={`${ws.id}:${officeMount.n}:${theme.resolved}`}
            ws={ws}
            dark={theme.resolved === "dark"}
            pinnedTaskId={taskId}
            replayFromEventId={officeMount.replayFrom}
            onReplayConsumed={() => setOfficeMount((m) => ({ ...m, replayFrom: null }))}
            onOpenChat={(id) => {
              setOffice(false);
              setComposing(false);
              setTaskId(id);
            }}
            onOpenActivity={(id) => {
              setTaskId(id);
              setShowActivity(true);
            }}
            onRunDemo={handleRunDemo}
            onBack={() => {
              setOffice(false);
              setTaskId(null);
            }}
            onMenu={() => setSidebarOpen(true)}
            onEventsSettled={officeSettled}
          />
        )}
        {ws && !office && taskId && currentTask && (
          <TaskView
            key={currentTask.id}
            ws={ws}
            wsIndex={wsIndex}
            task={currentTask}
            mode={mode}
            onBack={() => { setTaskId(null); setComposing(false); }}
            onSend={handleSend}
            onOpenActivity={() => setShowActivity(true)}
            onOpenOffice={() => setOffice(true)}
            onMenu={() => setSidebarOpen(true)}
          />
        )}
        {ws && !office && !taskId && (
          <NewTaskView
            key={ws.id}
            ws={ws}
            hasTasks={tasks.length > 0}
            onBack={() => setComposing(false)}
            onStart={handleStartTask}
            onMenu={() => setSidebarOpen(true)}
            onOpenMaterials={() => setSettingsTab("bahan")}
          />
        )}
      </main>

      {overlays}
    </div>
  );
}
