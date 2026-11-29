import { Monitor, Moon, Sun } from "lucide-react";
import { useThemeStore, type ThemePreference } from "@/lib/stores/theme";
import { cn } from "@/lib/utils";
import { SettingRow } from "./SettingRow";

const THEME_OPTIONS = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
] as const satisfies readonly { value: ThemePreference; label: string; icon: unknown }[];

export function GeneralSection() {
  const preference = useThemeStore((state) => state.preference);
  const setPreference = useThemeStore((state) => state.setPreference);

  return (
    <section aria-labelledby="settings-general" className="max-w-2xl">
      <h2 id="settings-general" className="mb-1 text-title">
        General
      </h2>
      <SettingRow label="Theme" description="Follow the system, or always use light or dark.">
        <div
          role="radiogroup"
          aria-label="Theme"
          className="inline-flex h-7 items-center rounded-md border p-0.5"
        >
          {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={preference === value}
              onClick={() => {
                setPreference(value);
              }}
              className={cn(
                "flex h-full items-center gap-1.5 rounded-sm px-2 text-small text-muted-foreground transition-colors duration-150 ease-out outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                preference === value && "bg-muted font-medium text-foreground",
              )}
            >
              <Icon className="size-3.5" aria-hidden />
              {label}
            </button>
          ))}
        </div>
      </SettingRow>
    </section>
  );
}
