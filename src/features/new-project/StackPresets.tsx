import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Button } from "@/components/ui/button";
import { presetProblem, sameChoices, type SavedPreset } from "@/core/stack/presets";
import type { ProjectCatalog } from "@/lib/ipc/scaffold";
import { useDeleteStackPreset, useStackPresets } from "./presetQueries";

export interface StackPresetsProps {
  id: string;
  catalog: ProjectCatalog;
  selected: readonly string[];
  disabled: boolean;
  onChange: (selected: string[]) => void;
}

/** DevLab's presets and the user's own. One that can't be used says why. */
export function StackPresets({ id, catalog, selected, disabled, onChange }: StackPresetsProps) {
  const saved = useStackPresets();
  const remove = useDeleteStackPreset();
  const [deleting, setDeleting] = useState<SavedPreset | null>(null);
  const own = saved.data ?? [];

  const preset = (key: string, label: string, choices: readonly string[]) => {
    const problem = presetProblem(catalog, choices);
    return (
      <PresetButton
        key={key}
        id={`${id}-preset-${key}`}
        label={label}
        problem={problem}
        chosen={sameChoices(choices, selected)}
        disabled={disabled}
        onChoose={() => {
          onChange([...choices]);
        }}
      />
    );
  };

  return (
    <section aria-labelledby={`${id}-presets`} className="flex flex-col gap-2">
      <h2 id={`${id}-presets`} className="text-title">
        Start with a preset
      </h2>
      <div className="flex flex-wrap gap-2">
        {catalog.presets.map((item) => preset(item.id, item.label, item.choices))}
      </div>
      {/* Not an empty list: the user would think that their presets are gone. */}
      {saved.isError ? (
        <ErrorPanel
          title="Couldn't load your presets"
          error={saved.error}
          onRetry={() => {
            void saved.refetch();
          }}
        />
      ) : null}
      {own.length > 0 ? (
        <div role="group" aria-label="Your presets" className="flex flex-col gap-1">
          <p className="text-caption font-medium text-muted-foreground" aria-hidden>
            Your presets
          </p>
          <ul className="flex flex-wrap gap-2">
            {own.map((item) => (
              <li key={item.id} className="flex items-start gap-0.5">
                {preset(item.id, item.name, item.choices)}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete the preset ${item.name}`}
                  title={`Delete the preset ${item.name}`}
                  aria-disabled={disabled}
                  onClick={() => {
                    if (!disabled) setDeleting(item);
                  }}
                >
                  <Trash2 aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-caption text-muted-foreground">
        A preset replaces the choices below. You can change them afterwards.
      </p>
      {deleting ? (
        <ConfirmDialog
          title={`Delete the preset "${deleting.name}"?`}
          confirmLabel="Delete preset"
          onConfirm={() => {
            const { name } = deleting;
            remove.mutate(deleting.id, {
              onSuccess: () => toast.success(`Deleted the preset "${name}"`),
            });
          }}
          onClose={() => {
            setDeleting(null);
          }}
        >
          <p>
            Only the preset is deleted. Projects that were created with it don't change, and neither
            do the choices on this page.
          </p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}

interface PresetButtonProps {
  id: string;
  label: string;
  problem: string | null;
  chosen: boolean;
  disabled: boolean;
  onChoose: () => void;
}

function PresetButton({ id, label, problem, chosen, disabled, onChoose }: PresetButtonProps) {
  return (
    <div className="flex max-w-60 flex-col gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-pressed={chosen}
        aria-disabled={disabled || problem !== null}
        aria-describedby={problem ? `${id}-problem` : undefined}
        className="aria-pressed:border-foreground aria-pressed:bg-muted/60"
        onClick={() => {
          if (!disabled && problem === null) onChoose();
        }}
      >
        <span className="truncate">{label}</span>
      </Button>
      {problem ? (
        <p id={`${id}-problem`} className="text-caption text-muted-foreground">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
