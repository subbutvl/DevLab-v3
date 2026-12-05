import { useState, type ReactNode } from "react";
import type { RunRow, StoredRun } from "@/core/health/runs";
import type { RunKind } from "@/core/providers/types";
import type { Project } from "@/core/types";
import type { RunPlan } from "@/lib/ipc/runs";
import { toastError } from "@/lib/utils/toast";
import { RunConfirm } from "./RunConfirm";
import { RunOutput } from "./RunOutput";
import { KIND_LABELS } from "./runLabels";
import { usePlanRun, useRunCommand, useTrust, type RunTarget } from "./runQueries";

interface Active {
  target: RunTarget;
  plan: RunPlan;
  /** Null while it runs. */
  result: StoredRun | null;
}

function runTitle(target: Pick<RunTarget, "kind" | "project">): string {
  return `${KIND_LABELS[target.kind]} of ${target.project.name}`;
}

export interface RunFlow {
  /** Asks Rust what would run, then shows the confirmation. */
  prepare: (row: RunRow<Project>, kind: RunKind) => void;
  trust: (row: RunRow<Project>) => void;
  showOutput: (row: RunRow<Project>, run: StoredRun) => void;
  /** Something runs, or trust or a plan is being asked for. */
  busy: boolean;
  /** The confirmation and the output dialogs, to render once. */
  dialogs: ReactNode;
}

/** Trusting, confirming, running and showing output (ADR-0015), for any list of rows. */
export function useRunFlow(): RunFlow {
  const trust = useTrust();
  const planRun = usePlanRun();
  const { run, lines, stop } = useRunCommand();
  const [confirming, setConfirming] = useState<{ target: RunTarget; plan: RunPlan } | null>(null);
  const [active, setActive] = useState<Active | null>(null);
  const [stored, setStored] = useState<{ row: RunRow<Project>; run: StoredRun } | null>(null);

  const prepare = (row: RunRow<Project>, kind: RunKind) => {
    if (row.stack === null || row.tool === null) return;
    const target: RunTarget = { project: row.project, stack: row.stack, tool: row.tool, kind };
    planRun.mutate(target, {
      onSuccess: (plan) => {
        setConfirming({ target, plan });
      },
      onError: (error) => {
        toastError(`Couldn't prepare the ${kind}`, error);
      },
    });
  };

  const start = (target: RunTarget, plan: RunPlan) => {
    setActive({ target, plan, result: null });
    run.mutate(
      { target, plan },
      {
        onSuccess: (result) => {
          setActive({ target, plan, result });
        },
        onError: (error) => {
          setActive(null);
          toastError(`Couldn't run the ${target.kind}`, error);
        },
      },
    );
  };

  const dialogs = (
    <>
      {confirming ? (
        <RunConfirm
          target={confirming.target}
          plan={confirming.plan}
          onClose={() => {
            setConfirming(null);
          }}
          onConfirm={() => {
            start(confirming.target, confirming.plan);
          }}
        />
      ) : null}
      {active ? (
        <RunOutput
          title={runTitle(active.target)}
          commandLine={active.plan.commandLine}
          lines={lines}
          run={active.result}
          onStop={stop}
          onClose={() => {
            setActive(null);
          }}
        />
      ) : null}
      {stored ? (
        <RunOutput
          title={runTitle({ kind: stored.run.kind, project: stored.row.project })}
          commandLine={stored.run.commandLine}
          lines={stored.run.output}
          run={stored.run}
          onClose={() => {
            setStored(null);
          }}
        />
      ) : null}
    </>
  );

  return {
    prepare,
    trust: (row) => {
      trust.mutate(row.project);
    },
    showOutput: (row, last) => {
      setStored({ row, run: last });
    },
    busy: run.isPending || planRun.isPending || trust.isPending,
    dialogs,
  };
}
