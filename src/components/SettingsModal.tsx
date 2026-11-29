"use client";

import { useState } from "react";
import type { Workspace } from "@/lib/types";
import { api } from "./api";
import { agentColor, Icon } from "./ui";

export type SettingsTab = "umum" | "agen" | "bahan";

type AgentDraft = { id?: string; roleKey?: string; name: string; description: string; instructions: string };

export function SettingsModal({
  ws,
  initialTab,
  onClose,
  onSaved,
  onError,
}: {
  ws: Workspace;
  initialTab: SettingsTab;
  onClose: () => void;
  onSaved: (w: Workspace, message?: string) => void | Promise<void>;
  onError: (msg: string) => void;
}) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [busy, setBusy] = useState(false);

  const [name, setName] = useState(ws.name);
  const [purpose, setPurpose] = useState(ws.purpose);
  const [instructions, setInstructions] = useState(ws.instructions);
  const [examples, setExamples] = useState(ws.exampleTasks.join("\n"));
  const [agents, setAgents] = useState<AgentDraft[]>(ws.agents.map((a) => ({ ...a })));
  const [matTitle, setMatTitle] = useState("");
  const [matContent, setMatContent] = useState("");

  async function run<T>(fn: () => Promise<T>) {
    setBusy(true);
    try {
      return await fn();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const saveGeneral = () =>
    run(async () => {
      const w = await api.updateWorkspace(ws.id, {
        name,
        purpose,
        instructions,
        exampleTasks: examples.split("\n"),
      });
      await onSaved(w, "Pengaturan ruang disimpan.");
    });

  const saveAgents = () =>
    run(async () => {
      const w = await api.updateWorkspace(ws.id, { agents });
      setAgents(w.agents.map((a) => ({ ...a })));
      await onSaved(w, "Daftar agen disimpan.");
    });

  const toggleArchive = () =>
    run(async () => {
      const w = await api.updateWorkspace(ws.id, { archived: !ws.archivedAt });
      await onSaved(w, w.archivedAt ? `Ruang “${w.name}” diarsipkan.` : `Ruang “${w.name}” dipulihkan.`);
      onClose();
    });

  const addMaterial = () =>
    run(async () => {
      await api.addMaterial(ws.id, matTitle, matContent);
      setMatTitle("");
      setMatContent("");
      await onSaved(await api.workspace(ws.id), "Bahan ditambahkan.");
    });

  const removeMaterial = (id: string) =>
    run(async () => {
      await api.deleteMaterial(ws.id, id);
      await onSaved(await api.workspace(ws.id), "Bahan dihapus.");
    });

  function readFile(file: File) {
    file.text().then((t) => {
      setMatContent(t);
      if (!matTitle) setMatTitle(file.name);
    });
  }

  const patchAgent = (i: number, p: Partial<AgentDraft>) => setAgents((list) => list.map((a, j) => (j === i ? { ...a, ...p } : a)));

  return (
    <div className="modal-wrap" role="dialog" aria-modal="true" aria-label="Pengaturan ruang" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} data-testid="settings-modal">
        <div className="bar">
          <div className="grow">
            <h2>Pengaturan ruang</h2>
            <div className="sub">{ws.name}</div>
          </div>
          <button className="round" onClick={onClose} aria-label="Tutup">{Icon.close}</button>
        </div>
        <div className="tabs" role="tablist">
          {(["umum", "agen", "bahan"] as const).map((t) => (
            <button key={t} role="tab" className="tab" aria-selected={tab === t} onClick={() => setTab(t)} data-testid={`tab-${t}`}>
              {t === "umum" ? "Umum" : t === "agen" ? `Agen (${ws.agents.length})` : `Bahan (${ws.materials.length})`}
            </button>
          ))}
        </div>

        <div className="body">
          {tab === "umum" && (
            <div>
              <label className="lbl" htmlFor="s-name">Nama ruang</label>
              <input id="s-name" className="field" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
              <label className="lbl" htmlFor="s-purpose">Tujuan</label>
              <textarea id="s-purpose" className="field" rows={2} value={purpose} onChange={(e) => setPurpose(e.target.value)} />
              <label className="lbl" htmlFor="s-instr">Instruksi ruang (dibaca Leader dan semua agen di ruang ini)</label>
              <textarea id="s-instr" className="field" rows={5} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
              <label className="lbl" htmlFor="s-ex">Contoh tugas (satu per baris)</label>
              <textarea id="s-ex" className="field" rows={3} value={examples} onChange={(e) => setExamples(e.target.value)} />
              <div className="row between" style={{ marginTop: 16 }}>
                <button className={`btn small ${ws.archivedAt ? "" : "danger"}`} onClick={toggleArchive} disabled={busy} data-testid="archive-toggle">
                  {ws.archivedAt ? "Pulihkan ruang" : "Arsipkan ruang"}
                </button>
                <button className="btn primary" onClick={saveGeneral} disabled={busy || !name.trim()} data-testid="save-general">
                  Simpan
                </button>
              </div>
              <p className="hint">Mengarsipkan menyembunyikan ruang dari daftar aktif. Tugas, chat, dan bahan tetap tersimpan.</p>
            </div>
          )}

          {tab === "agen" && (
            <div>
              <p className="hint" style={{ marginTop: 0 }}>
                Leader hanya bisa memilih agen dari daftar ini (dicek di backend). Maksimal 5 langkah agen per tugas.
              </p>
              {agents.map((a, i) => {
                const c = agentColor(i);
                return (
                  <div key={a.id ?? `new-${i}`} className="agent-edit" style={{ borderColor: c.border, background: c.bg }}>
                    <div className="row between">
                      <span className="tag" style={{ background: c.tag }}>{a.roleKey ?? "peran baru"}</span>
                      <button
                        className="btn small ghost"
                        onClick={() => setAgents((l) => l.filter((_, j) => j !== i))}
                        disabled={agents.length <= 1}
                      >
                        Hapus
                      </button>
                    </div>
                    <label className="lbl">Nama agen</label>
                    <input className="field" value={a.name} onChange={(e) => patchAgent(i, { name: e.target.value })} />
                    <label className="lbl">Tugas singkat (dibaca Leader saat memilih agen)</label>
                    <input className="field" value={a.description} onChange={(e) => patchAgent(i, { description: e.target.value })} />
                    <label className="lbl">Instruksi peran</label>
                    <textarea className="field" rows={3} value={a.instructions} onChange={(e) => patchAgent(i, { instructions: e.target.value })} />
                  </div>
                );
              })}
              <div className="row between">
                <button
                  className="btn small"
                  onClick={() => setAgents((l) => [...l, { name: "Agen baru", description: "", instructions: "" }])}
                  disabled={agents.length >= 12}
                >
                  + Tambah agen
                </button>
                <button className="btn primary" onClick={saveAgents} disabled={busy}>Simpan agen</button>
              </div>
            </div>
          )}

          {tab === "bahan" && (
            <div>
              <p className="hint" style={{ marginTop: 0 }}>
                Bahan hanya dibaca Leader dan agen saat bekerja di ruang <b>{ws.name}</b>.
              </p>
              <div className="stack" data-testid="material-list">
                {ws.materials.length === 0 && <div className="empty">Belum ada bahan.</div>}
                {ws.materials.map((m) => (
                  <div key={m.id} className="agent-edit" style={{ marginBottom: 0 }}>
                    <div className="row between">
                      <b>{m.title}</b>
                      <button className="btn small ghost" onClick={() => removeMaterial(m.id)} disabled={busy}>Hapus</button>
                    </div>
                    <div className="hint" style={{ whiteSpace: "pre-wrap", maxHeight: 90, overflow: "hidden" }}>
                      {m.content.slice(0, 300)}
                    </div>
                  </div>
                ))}
              </div>
              <h3 style={{ margin: "18px 0 0", fontSize: 15 }}>Tambah bahan</h3>
              <label className="lbl" htmlFor="m-title">Judul</label>
              <input id="m-title" className="field" value={matTitle} onChange={(e) => setMatTitle(e.target.value)} data-testid="material-title" />
              <label className="lbl" htmlFor="m-content">Isi (teks, catatan, transkrip, brief)</label>
              <textarea
                id="m-content"
                className="field"
                rows={6}
                value={matContent}
                onChange={(e) => setMatContent(e.target.value)}
                data-testid="material-content"
              />
              <div className="row between" style={{ marginTop: 10 }}>
                <label className="btn small ghost">
                  Pilih file teks…
                  <input
                    type="file"
                    accept=".txt,.md,.csv,.json,.srt,.vtt,text/*"
                    hidden
                    onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])}
                  />
                </label>
                <button
                  className="btn primary"
                  onClick={addMaterial}
                  disabled={busy || !matTitle.trim() || !matContent.trim()}
                  data-testid="material-add"
                >
                  Tambah bahan
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
