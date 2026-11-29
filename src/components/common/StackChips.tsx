import type { StackInfo } from "@/core/types";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export interface StackChipsProps {
  stacks: StackInfo[];
  /** Chips shown before collapsing the rest into "+n". */
  max?: number;
}

/** One chip per distinct framework, e.g. "Tauri" "React". Stack icons arrive with M5. */
export function StackChips({ stacks, max = 3 }: StackChipsProps) {
  if (stacks.length === 0) {
    return <span className="text-small text-muted-foreground">Other</span>;
  }

  const labels = [...new Set(stacks.map((stack) => stack.framework ?? stack.language))];
  const shown = labels.slice(0, max);
  const hidden = labels.length - shown.length;
  const details = stacks
    .map((stack) =>
      [stack.framework, stack.language, stack.root ? `${stack.root}/` : null]
        .filter(Boolean)
        .join(" · "),
    )
    .join("\n");

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex flex-wrap items-center gap-1" tabIndex={0}>
          {shown.map((label) => (
            <span
              key={label}
              className="rounded border px-1.5 py-px font-mono text-caption text-muted-foreground"
            >
              {label}
            </span>
          ))}
          {hidden > 0 ? (
            <span className="text-caption text-muted-foreground">+{hidden}</span>
          ) : null}
        </span>
      </TooltipTrigger>
      <TooltipContent className="whitespace-pre-line">{details}</TooltipContent>
    </Tooltip>
  );
}
