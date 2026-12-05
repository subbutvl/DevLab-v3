import { Fragment } from "react";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import type { RunPlan } from "@/lib/ipc/runs";
import type { RunTarget } from "./runQueries";

export interface RunConfirmProps {
  target: RunTarget;
  plan: RunPlan;
  onConfirm: () => void;
  onClose: () => void;
}

/** Exactly what runs and where, before it runs (ADR-0015 §3). */
export function RunConfirm({ target, plan, onConfirm, onClose }: RunConfirmProps) {
  const folder =
    target.stack.root === "" ? target.project.path : `${target.project.path}/${target.stack.root}`;
  return (
    <ConfirmDialog
      title={`Run ${target.kind === "build" ? "the build" : "the tests"} of ${target.project.name}?`}
      confirmLabel="Run"
      variant="default"
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <p>
        This runs the project&apos;s own code. It can do anything that you can do on this computer,
        and it can change the project&apos;s files, such as its build folders.
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">Command</dt>
        <dd className="font-mono break-all">{plan.commandLine}</dd>
        <dt className="text-muted-foreground">Folder</dt>
        <dd className="font-mono break-all">{folder}</dd>
        {plan.scripts.map((script) => (
          <Fragment key={script.name}>
            <dt className="text-muted-foreground">
              Script <span className="font-mono">{script.name}</span>
            </dt>
            <dd>
              <pre className="max-h-32 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-caption whitespace-pre-wrap">
                {script.command}
              </pre>
            </dd>
          </Fragment>
        ))}
      </dl>
      <p className="text-muted-foreground">
        It stops after 20 minutes, or when you press Stop. Its output stays on this computer.
      </p>
    </ConfirmDialog>
  );
}
