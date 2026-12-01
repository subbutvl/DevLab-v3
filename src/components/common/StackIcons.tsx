import { Folder } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { providerFor } from "@/core/providers/registry";
import type { StackInfo } from "@/core/types";

export interface StackIconsProps {
  stacks: StackInfo[];
  /** Icons shown before the rest collapse into "+n". */
  max?: number;
}

function describe(stack: StackInfo): string {
  return [stack.framework, stack.language, stack.root ? `${stack.root}/` : null]
    .filter(Boolean)
    .join(" · ");
}

export interface StackIconProps {
  /** The base name of a pair in public/stack-icons/. */
  name: string;
}

export function StackIcon({ name }: StackIconProps) {
  return (
    <>
      <img src={`/stack-icons/${name}-light.svg`} alt="" className="size-4 dark:hidden" />
      <img src={`/stack-icons/${name}-dark.svg`} alt="" className="hidden size-4 dark:block" />
    </>
  );
}

/** One icon per distinct stack; the tooltip lists stack, language and folder. */
export function StackIcons({ stacks, max = 3 }: StackIconsProps) {
  const icons = [
    ...new Set(stacks.flatMap((stack) => providerFor(stack.stack)?.iconFor(stack) ?? [])),
  ];
  const hidden = Math.max(0, icons.length - max);
  const lines = stacks.length > 0 ? stacks.map(describe) : ["Other"];

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span role="img" aria-label={lines.join(", ")} className="inline-flex items-center gap-1">
          {icons.length === 0 ? (
            <Folder className="size-4 text-muted-foreground" aria-hidden />
          ) : (
            icons.slice(0, max).map((name) => <StackIcon key={name} name={name} />)
          )}
          {hidden > 0 ? (
            <span className="text-caption text-muted-foreground">+{hidden}</span>
          ) : null}
        </span>
      </TooltipTrigger>
      <TooltipContent className="whitespace-pre-line">{lines.join("\n")}</TooltipContent>
    </Tooltip>
  );
}
