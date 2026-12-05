import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { KEPT_LINES, lastLines, type StoredRun } from "@/core/health/runs";
import type { RunKind } from "@/core/providers/types";
import type { Project, StackInfo } from "@/core/types";
import { getDb } from "@/db";
import { listProjectRuns, saveProjectRun } from "@/db/projectRuns";
import { askForTrust, listTrusted } from "@/lib/ipc/gitChanges";
import { toAppError } from "@/lib/ipc/errors";
import { cancelMeasure } from "@/lib/ipc/health";
import { onRunOutput, planRun, startRun, type RunPlan, type RunRequest } from "@/lib/ipc/runs";
import { queryKeys } from "@/lib/queryKeys";
import { toastError } from "@/lib/utils/toast";

/** Lines shown while it runs; the rest is dropped from the view, not from the tool. */
const MAX_SHOWN = 2_000;

export interface RunTarget {
  project: Project;
  stack: StackInfo;
  tool: string;
  kind: RunKind;
}

export function runRequest({ project, stack, tool, kind }: RunTarget): RunRequest {
  return { path: project.path, root: stack.root, tool, kind };
}

export function useProjectRuns() {
  return useQuery({
    queryKey: queryKeys.health.projectRuns,
    queryFn: async () => listProjectRuns(await getDb()),
  });
}

/** Shared with Settings → Git, which removes them. */
export function useTrustedPaths() {
  return useQuery({ queryKey: queryKeys.git.trusted, queryFn: listTrusted, staleTime: 0 });
}

/** Asks in Rust's native dialog, which says what trust allows. */
export function useTrust() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (project: Project) => askForTrust(project.path),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.git.all }),
    onError: (error) => {
      toastError("Couldn't trust the repository", error);
    },
  });
}

/** Reading what would run; runs nothing. */
export function usePlanRun() {
  return useMutation({ mutationFn: (target: RunTarget) => planRun(runRequest(target)) });
}

/** Runs one confirmed command, streams its output, and stores the result (ADR-0015 §6). */
export function useRunCommand() {
  const queryClient = useQueryClient();
  const [lines, setLines] = useState<string[]>([]);
  const runId = useRef<string | null>(null);

  const run = useMutation({
    mutationFn: async ({ target, plan }: { target: RunTarget; plan: RunPlan }) => {
      const id = crypto.randomUUID();
      runId.current = id;
      const all: string[] = [];
      setLines([]);
      const unlisten = await onRunOutput((from, line) => {
        if (from !== id) return;
        // Only for a run that ends in an error; Rust returns the last lines otherwise.
        all.push(line);
        if (all.length > KEPT_LINES) all.shift();
        setLines((shown) => (shown.length >= MAX_SHOWN ? shown : [...shown, line]));
      });
      const startedAt = new Date().toISOString();
      let stored: StoredRun;
      try {
        const done = await startRun(id, runRequest(target), plan);
        stored = {
          projectId: target.project.id,
          root: target.stack.root,
          stack: target.stack.stack,
          kind: target.kind,
          commandLine: plan.commandLine,
          startedAt,
          durationMs: done.durationMs,
          outcome: done.outcome,
          exitCode: done.exitCode,
          output: lastLines(done.lastLines),
        };
      } catch (error) {
        const appError = toAppError(error);
        // Nothing ran, so nothing is recorded. The dialog shows why.
        if (["NOT_TRUSTED", "CONFLICT", "NOT_ALLOWED", "INVALID_INPUT"].includes(appError.code)) {
          throw error;
        }
        stored = {
          projectId: target.project.id,
          root: target.stack.root,
          stack: target.stack.stack,
          kind: target.kind,
          commandLine: plan.commandLine,
          startedAt,
          durationMs: null,
          outcome: "error",
          exitCode: null,
          output: lastLines([
            ...all,
            appError.message,
            ...(appError.detail ? [appError.detail] : []),
          ]),
        };
      } finally {
        unlisten();
        runId.current = null;
      }
      await saveProjectRun(await getDb(), stored);
      return stored;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.health.projectRuns }),
  });

  /** Stops it and everything it started. */
  const stop = () => {
    const id = runId.current;
    if (id === null) return;
    cancelMeasure(id).catch((error: unknown) => {
      toastError("Couldn't stop it", error);
    });
  };

  return { run, lines, stop };
}
