import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { collectSizes } from "@/core/health/sizes";
import type { Project } from "@/core/types";
import { getDb } from "@/db";
import { listProjectSizes, saveProjectSizes } from "@/db/projectSizes";
import {
  cancelMeasure,
  measureProjects,
  onMeasureProgress,
  type MeasureProgress,
} from "@/lib/ipc/health";
import { queryKeys } from "@/lib/queryKeys";
import { toastError } from "@/lib/utils/toast";

/** The stored sizes. Measuring is only on click. */
export function useProjectSizes() {
  return useQuery({
    queryKey: queryKeys.health.sizes,
    queryFn: async () => listProjectSizes(await getDb()),
  });
}

export interface MeasureOutcome {
  measured: number;
  /** Projects that couldn't be measured, with why. */
  failed: { name: string; message: string }[];
  cancelled: boolean;
}

/** Measures projects, stores what was measured, and can be cancelled. */
export function useMeasureSizes() {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<MeasureProgress | null>(null);
  const [measureId, setMeasureId] = useState<string | null>(null);

  const measure = useMutation({
    mutationFn: async (projects: readonly Project[]): Promise<MeasureOutcome> => {
      const id = crypto.randomUUID();
      setMeasureId(id);
      setProgress(null);
      const unlisten = await onMeasureProgress((event) => {
        if (event.measureId === id) setProgress(event);
      });
      try {
        const results = await measureProjects({
          measureId: id,
          projects: projects.map(({ path, artifacts }) => ({
            path,
            artifacts: artifacts.map((artifact) => artifact.path),
          })),
        });
        const { sizes, failed, cancelled } = collectSizes(
          projects,
          results,
          new Date().toISOString(),
        );
        await saveProjectSizes(await getDb(), sizes);
        return { measured: sizes.length, failed, cancelled };
      } finally {
        unlisten();
        setMeasureId(null);
      }
    },
    onError: (error) => {
      toastError("Couldn't measure the projects", error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.health.sizes }),
  });

  const cancel = () => {
    if (measureId !== null) void cancelMeasure(measureId);
  };

  return { measure, progress, cancel };
}
