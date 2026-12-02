import { X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { StackProblem } from "@/core/stack/selection";
import type { ProjectCatalog } from "@/lib/ipc/scaffold";
import { SavePresetDialog } from "./SavePresetDialog";

export interface StackSummaryProps {
  catalog: ProjectCatalog;
  selected: readonly string[];
  problems: readonly StackProblem[];
  disabled: boolean;
  /** Whether the choices are a tested set, so they can be saved as a preset. */
  canSave: boolean;
  onRemove: (id: string) => void;
}

/** What is chosen, in the order of the catalog, and what doesn't work together. */
export function StackSummary(props: StackSummaryProps) {
  const { catalog, selected, problems, disabled, canSave, onRemove } = props;
  const [saving, setSaving] = useState(false);
  const chosen = catalog.choices.filter(({ id }) => selected.includes(id));
  const others = problems.filter(({ choice }) => !chosen.some(({ id }) => id === choice));

  return (
    <section aria-label="Your choices" className="flex flex-col gap-1">
      <h2 className="text-small font-medium">Your choices</h2>
      {chosen.length > 0 ? (
        <ul className="flex flex-col divide-y rounded-md border">
          {chosen.map(({ id, label }) => (
            <li key={id} className="flex flex-col px-2 py-1">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-small">{label}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove ${label}`}
                  title={`Remove ${label}`}
                  aria-disabled={disabled}
                  onClick={() => {
                    if (!disabled) onRemove(id);
                  }}
                >
                  <X aria-hidden />
                </Button>
              </div>
              {problems
                .filter(({ choice }) => choice === id)
                .map(({ reason }) => (
                  <p key={reason} className="pb-1 text-caption text-destructive">
                    {reason}
                  </p>
                ))}
            </li>
          ))}
        </ul>
      ) : null}
      {/* Says every problem, also when it's shown at a choice. */}
      <p role="status" className="sr-only">
        {[...new Set(problems.map(({ reason }) => reason))].join(" ")}
      </p>
      {others.map(({ reason }) => (
        <p key={reason} className="text-caption text-muted-foreground">
          {reason}
        </p>
      ))}
      {chosen.length > 0 ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          aria-disabled={disabled || !canSave}
          title={canSave ? undefined : "Only a combination that can be created can be saved."}
          onClick={() => {
            if (!disabled && canSave) setSaving(true);
          }}
        >
          Save as preset…
        </Button>
      ) : null}
      {saving ? (
        <SavePresetDialog
          labels={chosen.map(({ label }) => label)}
          choices={chosen.map(({ id }) => id)}
          onClose={() => {
            setSaving(false);
          }}
        />
      ) : null}
    </section>
  );
}
