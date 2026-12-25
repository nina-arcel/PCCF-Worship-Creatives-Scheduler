import { useCallback, useEffect, useState } from "react";

export type Theme = "light" | "dark";
// index.html applies the same choice before the page is drawn, so it never flashes.
const KEY = "pccf-theme";
const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

function chosen(): Theme | null {
  try {
    const value = localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#131a17" : "#f8f8f5");
}

/** Follows the device until the person picks a mode, then remembers their choice. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => chosen() ?? (systemDark.matches ? "dark" : "light"));
  useEffect(() => apply(theme), [theme]);
  useEffect(() => {
    const follow = () => { if (!chosen()) setTheme(systemDark.matches ? "dark" : "light"); };
    systemDark.addEventListener("change", follow);
    return () => systemDark.removeEventListener("change", follow);
  }, []);
  const toggle = useCallback(() => setTheme((current) => {
    const next = current === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Private browsing can refuse storage; the choice then lasts until reload.
    }
    return next;
  }), []);
  return { theme, toggle };
}
