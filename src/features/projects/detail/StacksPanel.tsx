import { StackIcons } from "@/components/common/StackIcons";
import type { StackInfo } from "@/core/types";
import { FlagBadge } from "@/components/common/FlagBadge";
import { Panel } from "@/components/common/Panel";
import { stackLabel } from "../stackLabel";

export interface StacksPanelProps {
  stacks: StackInfo[];
}

/** One card per stack. */
export function StacksPanel({ stacks }: StacksPanelProps) {
  return (
    <Panel title="Stacks">
      {stacks.length === 0 ? (
        <p className="text-small text-muted-foreground">
          DevLab doesn't know this kind of project.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {stacks.map((stack, index) => {
            const details = [
              stack.language,
              stack.packageManager,
              stack.targetFramework,
              stack.version,
            ].filter(Boolean);
            return (
              // Their order only changes when all of them are detected again.
              <li key={index} className="flex items-start gap-2 rounded-md border p-2">
                <StackIcons stacks={[stack]} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-small font-medium">{stackLabel(stack)}</span>
                    {stack.monorepo ? <FlagBadge label="Monorepo" tone="info" /> : null}
                  </div>
                  <p className="font-mono text-caption break-words text-muted-foreground">
                    {details.join(" · ")}
                  </p>
                  {stack.manifestName ? (
                    <p className="truncate font-mono text-caption" title={stack.manifestName}>
                      {stack.manifestName}
                    </p>
                  ) : null}
                </div>
                {stack.root ? (
                  <span
                    className="max-w-28 truncate font-mono text-caption text-muted-foreground"
                    title={`${stack.root}/`}
                  >
                    {stack.root}/
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
