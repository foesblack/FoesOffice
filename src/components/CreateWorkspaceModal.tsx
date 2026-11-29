"use client";

import { useEffect, useState } from "react";
import type { TemplateInfo, Workspace } from "@/lib/types";
import { api } from "./api";
import { Icon } from "./ui";

const BLANK = "__kosong__";

export function CreateWorkspaceModal({ onClose, onCreated }: { onClose: () => void; onCreated: (w: Workspace) => void }) {
  const [templates, setTemplates] = useState<TemplateInfo[]>([]);
  const [choice, setChoice] = useState<string>(BLANK);
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.templates().then(setTemplates).catch((e) => setError(e.message));
  }, []);

  function pick(key: string) {
    setChoice(key);
    if (!nameTouched) setName(key === BLANK ? "" : (templates.find((t) => t.key === key)?.name ?? ""));
  }

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const w = await api.createWorkspace(name, choice === BLANK ? null : choice);
      onCreated(w);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <div className="modal-wrap" role="dialog" aria-modal="true" aria-label="Buat ruang kerja" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} data-testid="create-modal">
        <div className="bar">
          <div className="grow">
            <h2>+ Ruang Kerja</h2>
            <div className="sub">Pilih template atau mulai dari ruang kosong. Semua isi bisa diedit setelah dibuat.</div>
          </div>
          <button className="round" onClick={onClose} aria-label="Tutup">{Icon.close}</button>
        </div>
        <div className="body">
          <div className="tpl-grid">
            <button className="tpl" aria-pressed={choice === BLANK} onClick={() => pick(BLANK)} data-testid="tpl-kosong">
              <b>Ruang kosong</b>
              <span className="hint">Untuk proyek baru. Mulai dengan agen dasar: Analis, Penulis, Reviewer.</span>
            </button>
            {templates.map((t) => (
              <button key={t.key} className="tpl" aria-pressed={choice === t.key} onClick={() => pick(t.key)} data-testid={`tpl-${t.key}`}>
                <b>{t.name}</b>
                <span className="hint">{t.tagline}</span>
                <span className="agents">
                  {t.agents.map((a) => (
                    <span key={a.name} className="chip" style={{ fontSize: 11 }}>{a.name}</span>
                  ))}
                </span>
              </button>
            ))}
          </div>
          <label className="lbl" htmlFor="ws-name">Nama ruang</label>
          <input
            id="ws-name"
            className="field"
            value={name}
            maxLength={80}
            placeholder="Contoh: Riwayat Pencarian"
            onChange={(e) => {
              setName(e.target.value);
              setNameTouched(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && name.trim()) create();
            }}
            data-testid="ws-name-input"
          />
          {error && <p className="err">{error}</p>}
          <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
            <button className="btn ghost" onClick={onClose}>Batal</button>
            <button className="btn primary" onClick={create} disabled={busy || !name.trim()} data-testid="ws-create">
              {busy ? "Membuat…" : "Buat ruang"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
