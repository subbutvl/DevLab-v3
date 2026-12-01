import { Check } from "lucide-react";
import { StackIcon } from "@/components/common/StackIcons";
import type { ChoiceState } from "@/core/stack/selection";
import type { CatalogChoice } from "@/lib/ipc/scaffold";
import { cn } from "@/lib/utils";

export interface ChoiceCardProps {
  id: string;
  choice: Pick<CatalogChoice, "label" | "description" | "icon">;
  state: ChoiceState;
  /** Something is being checked, so nothing can be changed. */
  disabled: boolean;
  onToggle: () => void;
}

/**
 * One choice. Only its name is the button, so that its accessible name is all of its visible
 * text, but the button's `after` covers the whole card. A blocked one can still have the
 * focus, so its reasons can be read.
 */
export function ChoiceCard({ id, choice, state, disabled, onToggle }: ChoiceCardProps) {
  const chosen = state.kind === "chosen";
  const blocked = state.kind === "blocked";
  return (
    <div
      className={cn(
        "relative flex min-w-0 items-start gap-2 rounded-md border p-2 has-focus-visible:ring-2 has-focus-visible:ring-ring",
        chosen ? "border-foreground bg-muted/60" : "bg-background",
        blocked ? "border-dashed" : "hover:bg-muted/60",
      )}
    >
      {choice.icon === null ? null : (
        <span className="mt-0.5 shrink-0" aria-hidden>
          <StackIcon name={choice.icon} />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col items-start">
        <button
          type="button"
          aria-pressed={chosen}
          aria-disabled={blocked || disabled}
          aria-describedby={blocked ? `${id}-text ${id}-reasons` : `${id}-text`}
          className={cn(
            "text-left text-body outline-none after:absolute after:inset-0 after:rounded-md",
            blocked ? "cursor-not-allowed text-muted-foreground" : "cursor-pointer",
          )}
          onClick={() => {
            if (!blocked && !disabled) onToggle();
          }}
        >
          {choice.label}
        </button>
        <span id={`${id}-text`} className="text-caption text-muted-foreground">
          {choice.description}
        </span>
        {blocked ? (
          <span id={`${id}-reasons`} className="mt-1 text-caption text-foreground">
            {state.reasons.join(" ")}
          </span>
        ) : null}
      </div>
      {/* Always takes up its space, so the text doesn't move. */}
      <Check className={cn("mt-0.5 size-4 shrink-0", !chosen && "invisible")} aria-hidden />
    </div>
  );
}
