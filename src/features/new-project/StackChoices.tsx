import { Button } from "@/components/ui/button";
import {
  choiceState,
  chosenIn,
  clearCategory,
  selectionProblems,
  toggleChoice,
} from "@/core/stack/selection";
import type { CatalogChoice, ProjectCatalog } from "@/lib/ipc/scaffold";
import { ChoiceCard } from "./ChoiceCard";

export interface StackChoicesProps {
  id: string;
  catalog: ProjectCatalog;
  selected: readonly string[];
  disabled: boolean;
  onChange: (selected: string[]) => void;
}

/** Presets, and every choice as a card. Blocked ones say why. */
export function StackChoices({ id, catalog, selected, disabled, onChange }: StackChoicesProps) {
  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby={`${id}-presets`} className="flex flex-col gap-2">
        <h2 id={`${id}-presets`} className="text-title">
          Start with a preset
        </h2>
        <div className="flex flex-wrap gap-2">
          {catalog.presets.map((preset) => {
            const [problem] = selectionProblems(catalog, preset.choices);
            const chosen =
              preset.choices.length === selected.length &&
              preset.choices.every((choice) => selected.includes(choice));
            return (
              <div key={preset.id} className="flex flex-col gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-pressed={chosen}
                  aria-disabled={disabled || problem !== undefined}
                  aria-describedby={problem ? `${id}-${preset.id}-problem` : undefined}
                  className="aria-pressed:border-foreground aria-pressed:bg-muted/60"
                  onClick={() => {
                    if (!disabled && problem === undefined) onChange([...preset.choices]);
                  }}
                >
                  {preset.label}
                </Button>
                {problem ? (
                  <p
                    id={`${id}-${preset.id}-problem`}
                    className="text-caption text-muted-foreground"
                  >
                    {problem.reason}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
        <p className="text-caption text-muted-foreground">
          A preset replaces the choices below. You can change them afterwards.
        </p>
      </section>

      {catalog.categories.map((category) => {
        const choices = catalog.choices.filter((choice) => choice.category === category.id);
        const groups = [...new Set(choices.map(({ group }) => group))];
        const { none } = category;
        const empty = chosenIn(catalog, selected, category.id).length === 0;
        if (choices.length === 0) return null;
        return (
          <section
            key={category.id}
            aria-labelledby={`${id}-${category.id}`}
            className="flex flex-col gap-2"
          >
            <div className="flex flex-wrap items-baseline gap-x-2">
              <h2 id={`${id}-${category.id}`} className="text-title">
                {category.label}
              </h2>
              <span className="text-caption text-muted-foreground">
                {category.required
                  ? category.multiple
                    ? "Choose one or more"
                    : "Choose one"
                  : category.multiple
                    ? "Optional"
                    : "Optional, one at most"}
              </span>
            </div>
            {groups.map((group, index) => (
              <Group key={group} label={group}>
                {none !== null && index === 0 ? (
                  <ChoiceCard
                    id={`${id}-none-${category.id}`}
                    choice={{ ...none, icon: null }}
                    state={{ kind: empty ? "chosen" : "available" }}
                    disabled={disabled}
                    onToggle={() => {
                      // Clicking it again changes nothing, because something has to be shown.
                      if (!empty) onChange(clearCategory(catalog, selected, category.id));
                    }}
                  />
                ) : null}
                {choices
                  .filter((choice) => choice.group === group)
                  .map((choice: CatalogChoice) => (
                    <ChoiceCard
                      key={choice.id}
                      id={`${id}-choice-${choice.id}`}
                      choice={choice}
                      state={choiceState(catalog, selected, choice.id)}
                      disabled={disabled}
                      onToggle={() => {
                        onChange(toggleChoice(catalog, selected, choice.id));
                      }}
                    />
                  ))}
              </Group>
            ))}
          </section>
        );
      })}
    </div>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  const cards = (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-2">{children}</div>
  );
  if (label === "") return cards;
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1">
      <p className="text-caption font-medium text-muted-foreground" aria-hidden>
        {label}
      </p>
      {cards}
    </div>
  );
}
