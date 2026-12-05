import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { StoredCheck } from "@/core/health/dependencies";
import type { DependencyCheck, DependencyReport } from "@/core/providers/types";
import type { Project, StackInfo } from "@/core/types";
import { getDb } from "@/db";
import { listDependencyChecks, saveDependencyCheck } from "@/db/dependencyChecks";
import { checkDependencies } from "@/lib/ipc/deps";
import { toAppError } from "@/lib/ipc/errors";
import { cancelMeasure } from "@/lib/ipc/health";
import { queryKeys } from "@/lib/queryKeys";
import { toastError } from "@/lib/utils/toast";

/** One stack to check, after the user confirmed. */
export interface CheckTarget {
  project: Project;
  stack: StackInfo;
  check: DependencyCheck;
}

export interface CheckProgress {
  index: number;
  count: number;
  name: string;
}

export interface CheckOutcome {
  checked: number;
  failed: number;
  cancelled: boolean;
}

export function useDependencyChecks() {
  return useQuery({
    queryKey: queryKeys.health.dependencyChecks,
    queryFn: async () => listDependencyChecks(await getDb()),
  });
}

/** A failure that the tool couldn't even report, such as Node.js not being found. */
function failedReport(error: unknown): DependencyReport {
  const appError = toAppError(error);
  return { ok: false, message: appError.message, detail: appError.detail ?? null };
}

/** Runs the confirmed checks one after another (SPEC-phase-7.md §9). */
export function useCheckDependencies() {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<CheckProgress | null>(null);
  const current = useRef<{ id: string; cancelled: boolean } | null>(null);

  const run = useMutation({
    mutationFn: async (targets: readonly CheckTarget[]): Promise<CheckOutcome> => {
      const outcome: CheckOutcome = { checked: 0, failed: 0, cancelled: false };
      const db = await getDb();
      try {
        for (const [index, { project, stack, check }] of targets.entries()) {
          const id = crypto.randomUUID();
          current.current = { id, cancelled: current.current?.cancelled ?? false };
          if (current.current.cancelled) {
            outcome.cancelled = true;
            break;
          }
          setProgress({ index, count: targets.length, name: project.name });
          let report: DependencyReport;
          try {
            const output = await checkDependencies(id, {
              path: project.path,
              root: stack.root,
              tool: check.tool,
            });
            report = check.read(output.outdated, output.vulnerable);
          } catch (error) {
            if (toAppError(error).code === "CANCELLED") {
              outcome.cancelled = true;
              break;
            }
            report = failedReport(error);
          }
          const stored: StoredCheck = {
            projectId: project.id,
            root: stack.root,
            stack: stack.stack,
            checkedAt: new Date().toISOString(),
            report,
          };
          await saveDependencyCheck(db, stored);
          outcome.checked += 1;
          if (!report.ok) outcome.failed += 1;
          await queryClient.invalidateQueries({ queryKey: queryKeys.health.dependencyChecks });
        }
      } finally {
        current.current = null;
        setProgress(null);
      }
      return outcome;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.health.dependencyChecks }),
    onError: (error) => {
      toastError("Couldn't check the dependencies", error);
    },
  });

  /** Stops the running check; the ones after it aren't started. */
  const cancel = () => {
    const running = current.current;
    if (running === null) return;
    running.cancelled = true;
    cancelMeasure(running.id).catch((error: unknown) => {
      toastError("Couldn't cancel", error);
    });
  };

  return { run, progress, cancel };
}
