// Avatar orisinal berbasis SVG: Leader (mahkota kecil), Anda, dan agen (warna per agen).
const HAIR = ["#3b2a1e", "#1f1b24", "#6b3b1d", "#2a2320", "#4a3426"];
const SKIN = ["#f2c9a0", "#e8b48f", "#f5d2b0", "#d9a37e", "#f0c49c"];

export function Avatar({
  who,
  index = 0,
  color,
  size = 34,
  label,
}: {
  who: "leader" | "user" | "agent" | "tim";
  index?: number;
  color?: string;
  size?: number;
  label?: string;
}) {
  const common = { width: size, height: size, viewBox: "0 0 40 40", role: "img" as const, "aria-label": label ?? who, className: "avatar" };
  if (who === "user") {
    return (
      <svg {...common}>
        <circle cx="20" cy="20" r="19" fill="var(--user-tag)" />
        <circle cx="20" cy="16" r="7" fill="#fff7e6" />
        <path d="M7 34c2.5-7 8-10 13-10s10.5 3 13 10" fill="#fff7e6" />
      </svg>
    );
  }
  if (who === "tim") {
    return (
      <svg {...common}>
        <circle cx="20" cy="20" r="19" fill="var(--muted)" />
        <circle cx="14" cy="17" r="5" fill="var(--bg)" />
        <circle cx="26" cy="17" r="5" fill="var(--bg)" />
        <path d="M6 31c2-5 5-7 8-7s6 2 8 7M18 31c2-5 5-7 8-7s6 2 8 7" fill="var(--bg)" />
      </svg>
    );
  }
  const leader = who === "leader";
  const hair = leader ? "#1b1714" : HAIR[index % HAIR.length];
  const skin = leader ? "#f0c49c" : SKIN[index % SKIN.length];
  return (
    <svg {...common}>
      <circle cx="20" cy="20" r="19" fill={leader ? "#2a2a28" : color ?? "var(--a0-tag)"} />
      <path d="M8 38c1.5-7 6-10 12-10s10.5 3 12 10" fill={leader ? "#3a3b3d" : "rgba(255,255,255,0.28)"} />
      {leader && <path d="M18 28l2 6 2-6z" fill="#e0b232" />}
      <circle cx="20" cy="18" r="9.5" fill={hair} />
      <circle cx="20" cy="20" r="8" fill={skin} />
      <ellipse cx="20" cy="13.5" rx="8.5" ry="3.6" fill={hair} />
      <circle cx="17" cy="20" r="1.3" fill="#2a2a28" />
      <circle cx="23" cy="20" r="1.3" fill="#2a2a28" />
      <circle cx="15" cy="23" r="1.4" fill="#f09aa8" opacity="0.7" />
      <circle cx="25" cy="23" r="1.4" fill="#f09aa8" opacity="0.7" />
      {leader && <path d="M14 9l3 3 3-5 3 5 3-3-1 5H15z" fill="#e0b232" stroke="#2a2a28" strokeWidth="0.6" />}
    </svg>
  );
}
