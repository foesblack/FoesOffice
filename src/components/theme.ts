"use client";

import { useCallback, useEffect, useState } from "react";

export type ThemePref = "sistem" | "terang" | "gelap";
import { THEME_KEY } from "./themeScript";

export { THEME_KEY };

function systemDark() {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function apply(pref: ThemePref): "light" | "dark" {
  const resolved = pref === "gelap" || (pref === "sistem" && systemDark()) ? "dark" : "light";
  const r = document.documentElement;
  r.setAttribute("data-theme", resolved);
  r.setAttribute("data-tema", pref);
  return resolved;
}

function readPref(): ThemePref {
  if (typeof document === "undefined") return "sistem";
  const p = document.documentElement.getAttribute("data-tema");
  return p === "terang" || p === "gelap" ? p : "sistem";
}

export function useTheme() {
  const [pref, setPrefState] = useState<ThemePref>(readPref);
  const [resolved, setResolved] = useState<"light" | "dark">(() =>
    typeof document !== "undefined" && document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light",
  );

  // Ikuti perubahan tema sistem saat pilihan "Ikuti sistem".
  useEffect(() => {
    if (pref !== "sistem" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => setResolved(apply("sistem"));
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [pref]);

  const setPref = useCallback((p: ThemePref) => {
    try {
      localStorage.setItem(THEME_KEY, p);
    } catch {
      /* penyimpanan diblokir: tema tetap berlaku untuk sesi ini */
    }
    setPrefState(p);
    setResolved(apply(p));
  }, []);

  return { pref, resolved, setPref };
}
