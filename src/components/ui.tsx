import type { TaskStatus, RunStatus, StepStatus } from "@/lib/types";

export const STATUS_LABEL: Record<TaskStatus | RunStatus | StepStatus, string> = {
  baru: "Baru",
  berjalan: "Berjalan",
  merencanakan: "Leader merencanakan",
  merangkum: "Leader merangkum",
  selesai: "Selesai",
  butuh_info: "Butuh info",
  gagal: "Gagal",
  menunggu: "Menunggu",
};

export function StatusChip({ status }: { status: TaskStatus | RunStatus | StepStatus }) {
  const running = status === "berjalan" || status === "merencanakan" || status === "merangkum";
  return (
    <span className={`chip s-${status}`}>
      {running && <span className="dot pulse" style={{ background: "var(--accent)" }} />}
      {STATUS_LABEL[status]}
    </span>
  );
}

// Warna per agen memakai token CSS (lihat globals.css) agar ikut tema terang/gelap.
export const AGENT_COLORS = [0, 1, 2, 3, 4].map((i) => ({
  bg: `var(--a${i}-bg)`,
  border: `var(--a${i}-line)`,
  tag: `var(--a${i}-tag)`,
}));

export function agentColor(index: number) {
  return AGENT_COLORS[((index % AGENT_COLORS.length) + AGENT_COLORS.length) % AGENT_COLORS.length];
}

export function fmtTime(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** "29 Nov 03.24 WIB" — selalu zona Asia/Jakarta. */
export function fmtWIB(iso: string | null | undefined) {
  if (!iso) return "";
  const parts = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("day")} ${get("month")} ${get("hour")}.${get("minute")} WIB`;
}

export const Icon = {
  menu: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
      <path d="M5 9h14M5 15h14" />
    </svg>
  ),
  back: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M15 5l-7 7 7 7" />
    </svg>
  ),
  more: (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
    </svg>
  ),
  close: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  ),
  home: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 11l8-7 8 7v9H4z" /><path d="M10 20v-6h4v6" />
    </svg>
  ),
  chat: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden>
      <path d="M4 5h16v11H9l-5 4z" />
    </svg>
  ),
  office: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden>
      <path d="M12 3l9 5-9 5-9-5z" /><path d="M3 13l9 5 9-5" />
    </svg>
  ),
  tasks: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V2h6v2M9 12l2 2 4-4" />
    </svg>
  ),
  activity: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden width="18" height="18">
      <path d="M3 12h4l3-8 4 16 3-8h4" />
    </svg>
  ),
};
