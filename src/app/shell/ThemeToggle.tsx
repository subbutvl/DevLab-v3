import { Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { nextThemePreference, useThemeStore, type ThemePreference } from "@/lib/stores/theme";

const ICONS = { system: Monitor, light: Sun, dark: Moon } as const;
const LABELS: Record<ThemePreference, string> = { system: "System", light: "Light", dark: "Dark" };

export function ThemeToggle() {
  const preference = useThemeStore((state) => state.preference);
  const setPreference = useThemeStore((state) => state.setPreference);
  const Icon = ICONS[preference];
  const next = nextThemePreference(preference);
  const label = `Theme: ${LABELS[preference]}. Switch to ${LABELS[next]}`;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          onClick={() => {
            setPreference(next);
          }}
        >
          <Icon aria-hidden />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}
