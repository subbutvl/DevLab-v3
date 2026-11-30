import type { KeyboardEvent } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UnsavedDot } from "@/components/common/UnsavedDot";
import { cn } from "@/lib/utils";

export type DetailTab = "overview" | "files";

const tabClass =
  "flex h-8 items-center gap-1.5 border-b-2 px-2.5 text-small font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

const TABS: readonly { id: DetailTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "files", label: "Files" },
];

const LATER = [
  { label: "Git", phase: "Phase 2" },
  { label: "AI Context", phase: "Phase 3" },
];

export interface DetailTabsProps {
  active: DetailTab;
  /** A file in this project has unsaved changes. */
  unsaved: boolean;
  onChange: (tab: DetailTab) => void;
  /** Id of the panel below. */
  panelId: string;
}

/** Left and right move the focus. Enter opens a tab, because opening one reads files. */
function moveFocus(event: KeyboardEvent<HTMLDivElement>): void {
  const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
  if (step === 0) return;
  const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")];
  const current = tabs.findIndex((tab) => tab === document.activeElement);
  tabs[(current + step + tabs.length) % tabs.length]?.focus();
  event.preventDefault();
}

/** Tabs of later phases can get focus too, so their tooltip can be read. */
export function DetailTabs({ active, unsaved, onChange, panelId }: DetailTabsProps) {
  return (
    <div role="tablist" aria-label="Project" className="flex border-b px-2" onKeyDown={moveFocus}>
      {TABS.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={id === active}
          aria-controls={id === active ? panelId : undefined}
          className={cn(
            tabClass,
            id === active
              ? "border-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
          onClick={() => {
            onChange(id);
          }}
        >
          {label}
          {id === "files" && unsaved ? <UnsavedDot /> : null}
        </button>
      ))}
      {LATER.map(({ label, phase }) => (
        <Tooltip key={label}>
          <TooltipTrigger asChild>
            <button
              type="button"
              role="tab"
              aria-selected={false}
              aria-disabled
              aria-label={`${label} (${phase})`}
              className={cn(
                tabClass,
                "cursor-default border-transparent text-muted-foreground opacity-60",
              )}
            >
              {label}
            </button>
          </TooltipTrigger>
          <TooltipContent>{phase}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}
