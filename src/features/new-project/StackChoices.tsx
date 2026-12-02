import { choiceState, chosenIn, clearCategory, toggleChoice } from "@/core/stack/selection";
import type { CatalogChoice, ProjectCatalog } from "@/lib/ipc/scaffold";
import { ChoiceCard } from "./ChoiceCard";
import { StackPresets } from "./StackPresets";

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
      <StackPresets
        id={id}
        catalog={catalog}
        selected={selected}
        disabled={disabled}
        onChange={onChange}
      />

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
