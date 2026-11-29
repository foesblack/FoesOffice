"use client";

import { useEffect, useRef, useState } from "react";
import type { ThemePref } from "./theme";
import { Icon } from "./ui";

export interface MenuItem {
  label: string;
  onClick: () => void;
  testId?: string;
  disabled?: boolean;
}

const THEMES: { value: ThemePref; label: string }[] = [
  { value: "sistem", label: "Ikuti sistem" },
  { value: "terang", label: "Terang" },
  { value: "gelap", label: "Gelap" },
];

/** Menu tiga titik: aksi ruang + pilihan tema (tersimpan setelah reload). */
export function MoreMenu({
  items,
  theme,
  onTheme,
  className = "round",
}: {
  items: MenuItem[];
  theme: ThemePref;
  onTheme: (p: ThemePref) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div className="more" ref={ref}>
      <button className={className} onClick={() => setOpen((v) => !v)} aria-label="Menu" aria-haspopup="menu" aria-expanded={open} data-testid="more-menu">
        {Icon.more}
      </button>
      {open && (
        <div className="more-pop" role="menu">
          {items.map((it) => (
            <button
              key={it.label}
              role="menuitem"
              className="more-item"
              disabled={it.disabled}
              data-testid={it.testId}
              onClick={() => {
                setOpen(false);
                it.onClick();
              }}
            >
              {it.label}
            </button>
          ))}
          <div className="more-sep" />
          <div className="more-label" id="tema-label">Tema</div>
          <div role="radiogroup" aria-labelledby="tema-label" className="more-themes">
            {THEMES.map((t) => (
              <button
                key={t.value}
                role="radio"
                aria-checked={theme === t.value}
                className="more-theme"
                onClick={() => onTheme(t.value)}
                data-testid={`tema-${t.value}`}
              >
                <span className="radio" aria-hidden />
                {t.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
