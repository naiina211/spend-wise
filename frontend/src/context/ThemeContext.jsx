import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

const ThemeContext = createContext(null);
const KEY = "spendwise-theme";
const ORDER = ["light", "dark", "system"];

const read = () => { try { return localStorage.getItem(KEY) || "system"; } catch { return "system"; } };
const prefersDark = () => window.matchMedia("(prefers-color-scheme: dark)").matches;

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(read);   // "light" | "dark" | "system"
  const [systemDark, setSystemDark] = useState(prefersDark);
  const dark = theme === "dark" || (theme === "system" && systemDark);

  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e) => setSystemDark(e.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => { document.documentElement.classList.toggle("dark", dark); }, [dark]);

  const setTheme = useCallback((next) => {
    setThemeState(next);
    try { localStorage.setItem(KEY, next); } catch { /* private mode: the choice just won't persist */ }
  }, []);
  const cycle = useCallback(() => setTheme(ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length]), [theme, setTheme]);

  const value = useMemo(() => ({ theme, dark, setTheme, cycle }), [theme, dark, setTheme, cycle]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside <ThemeProvider>");
  return ctx;
}
