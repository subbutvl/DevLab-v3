import { useState } from "react";
import { CopyButton } from "@/components/common/CopyButton";
import { Input } from "@/components/ui/input";
import type { Dependency, StackInfo } from "@/core/types";
import { CollapsiblePanel } from "@/components/common/Panel";
import { stackTitle } from "../stackLabel";

export interface ManifestPanelProps {
  stacks: StackInfo[];
}

/** Scripts by stack. They can be copied but not run. */
export function ScriptsPanel({ stacks }: ManifestPanelProps) {
  const groups = stacks
    .map((stack) => ({ title: stackTitle(stack), scripts: Object.entries(stack.scripts) }))
    .filter((group) => group.scripts.length > 0);
  if (groups.length === 0) return null;
  const count = groups.reduce((sum, group) => sum + group.scripts.length, 0);

  return (
    <CollapsiblePanel title="Scripts" meta={count}>
      {groups.map((group, index) => (
        <section key={index} aria-label={group.title}>
          {groups.length > 1 ? (
            <h3 className="mb-1 text-small font-medium">{group.title}</h3>
          ) : null}
          <dl>
            {group.scripts.map(([name, command]) => (
              <div key={name} className="flex min-h-6 items-center gap-2 font-mono text-small">
                <dt className="w-32 shrink-0 truncate" title={name}>
                  {name}
                </dt>
                <dd className="flex min-w-0 flex-1 items-center gap-1 text-muted-foreground">
                  <span className="truncate" title={command}>
                    {command}
                  </span>
                  <CopyButton label={`Copy the ${name} command`} text={command} />
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </CollapsiblePanel>
  );
}

/** Dependencies by stack, split into runtime and development. */
export function DependenciesPanel({ stacks }: ManifestPanelProps) {
  const [filter, setFilter] = useState("");
  const total = stacks.reduce((sum, stack) => sum + stack.dependencies.length, 0);
  if (total === 0) return null;

  const wanted = filter.trim().toLowerCase();
  const groups = stacks
    .flatMap((stack) => {
      const matching = stack.dependencies.filter(({ name }) => name.toLowerCase().includes(wanted));
      const title = stackTitle(stack);
      return [
        { title: `${title}: runtime`, list: matching.filter(({ dev }) => !dev) },
        { title: `${title}: development`, list: matching.filter(({ dev }) => dev) },
      ];
    })
    .filter((group) => group.list.length > 0);

  return (
    <CollapsiblePanel title="Dependencies" meta={total}>
      <Input
        aria-label="Filter dependencies"
        placeholder="Filter dependencies"
        className="max-w-64"
        value={filter}
        onChange={(event) => {
          setFilter(event.target.value);
        }}
      />
      {groups.length === 0 ? (
        <p role="status" className="text-small text-muted-foreground">
          No dependencies match.
        </p>
      ) : null}
      {groups.map((group, index) => (
        <DependencyGroup key={index} title={group.title} list={group.list} />
      ))}
    </CollapsiblePanel>
  );
}

function DependencyGroup({ title, list }: { title: string; list: Dependency[] }) {
  return (
    <section aria-label={title}>
      <h3 className="mb-1 text-small font-medium">
        {title} <span className="text-muted-foreground tabular-nums">({list.length})</span>
      </h3>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-x-4">
        {list.map(({ name, version }, index) => (
          <li key={index} className="flex min-w-0 items-center gap-2 py-0.5 font-mono text-small">
            <span className="truncate" title={name}>
              {name}
            </span>
            <span className="ml-auto max-w-24 truncate text-muted-foreground" title={version}>
              {version}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
