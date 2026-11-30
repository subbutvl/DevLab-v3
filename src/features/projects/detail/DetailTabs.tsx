import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const tabClass = "flex h-8 items-center border-b-2 px-2.5 text-small font-medium outline-none";
const focusClass = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

const LATER = [
  { label: "Files", phase: "Phase 2" },
  { label: "Git", phase: "Phase 2" },
  { label: "AI Context", phase: "Phase 3" },
];

export interface DetailTabsProps {
  /** Id of the Overview panel. */
  panelId: string;
}

/** Only Overview works for now. The others can get focus, so their tooltip can be read. */
export function DetailTabs({ panelId }: DetailTabsProps) {
  return (
    <div role="tablist" aria-label="Project" className="flex border-b px-2">
      <button
        type="button"
        role="tab"
        aria-selected
        aria-controls={panelId}
        className={`${tabClass} ${focusClass} border-foreground`}
      >
        Overview
      </button>
      {LATER.map(({ label, phase }) => (
        <Tooltip key={label}>
          <TooltipTrigger asChild>
            <button
              type="button"
              role="tab"
              aria-selected={false}
              aria-disabled
              aria-label={`${label} (${phase})`}
              className={`${tabClass} ${focusClass} cursor-default border-transparent text-muted-foreground opacity-60`}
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
