import { useEffect } from "react";
import { useResolvedTheme } from "@/lib/stores/theme";

/** Mirrors the resolved theme onto <html class="dark">. */
export function ThemeSync() {
  const theme = useResolvedTheme();
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", theme === "dark");
    root.style.colorScheme = theme;
  }, [theme]);
  return null;
}
