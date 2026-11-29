"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { AgentMessage } from "@/lib/agentMessages";

/**
 * Pesan Anda ↔ Leader ↔ agen untuk satu tugas, dari backend.
 * Muat penuh sekali, lalu tiap detik hanya mengambil pesan baru (tanpa refresh halaman).
 */
export function useAgentMessages(taskId: string | null, intervalMs = 1000) {
  const [state, setState] = useState<{ taskId: string | null; messages: AgentMessage[]; error: string | null }>({
    taskId: null,
    messages: [],
    error: null,
  });
  const lastIdRef = useRef(0);

  useEffect(() => {
    if (!taskId) return;
    let alive = true;
    lastIdRef.current = 0;
    const load = async (initial: boolean) => {
      try {
        const r = await fetch(`/api/tasks/${taskId}/agent-messages?after=${initial ? 0 : lastIdRef.current}`, { cache: "no-store" });
        const d = await r.json();
        if (!alive) return;
        if (!r.ok) throw new Error(d.error ?? `Galat ${r.status}`);
        lastIdRef.current = Math.max(lastIdRef.current, d.lastId);
        setState((s) =>
          initial || s.taskId !== taskId
            ? { taskId, messages: d.messages, error: null }
            : d.messages.length
              ? { ...s, messages: [...s.messages, ...d.messages.filter((m: AgentMessage) => !s.messages.some((x) => x.id === m.id))], error: null }
              : s,
        );
      } catch (e) {
        if (alive) setState((s) => ({ ...s, error: e instanceof Error ? e.message : String(e) }));
      }
    };
    load(true);
    const t = setInterval(() => load(false), intervalMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [taskId, intervalMs]);

  const messages = useMemo(() => (state.taskId === taskId ? state.messages : []), [state, taskId]);
  return { messages, error: state.taskId === taskId ? state.error : null };
}
