import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Panel } from "@/components/common/Panel";
import { Button } from "@/components/ui/button";
import type { CleanupReview } from "@/core/health/cleanup";
import type { SizeRow } from "@/core/health/sizes";
import type { Project } from "@/core/types";
import { formatBytes, pluralize } from "@/lib/utils/format";
import { TRASH_NAME } from "@/lib/utils/platform";
import { CleanupConfirm } from "./CleanupConfirm";
import type { useCleanup } from "./cleanupQueries";

export interface ProjectCleanupPanelProps {
  row: SizeRow<Project>;
  cleanup: ReturnType<typeof useCleanup>;
  /** Measuring is running. */
  measuring: boolean;
  /** Measures again after a cleanup, so the sizes are current. */
  onMeasure: () => void;
}

/** The project's build folders, to move to the trash after a confirmation (SPEC §5). */
export function ProjectCleanupPanel({
  row,
  cleanup,
  measuring,
  onMeasure,
}: ProjectCleanupPanelProps) {
  const { project, size } = row;
  const [unchecked, setUnchecked] = useState<ReadonlySet<string>>(new Set());
  const [review, setReview] = useState<CleanupReview<Project> | null>(null);
  const [stayed, setStayed] = useState<{ path: string; reason: string }[]>([]);
  const { check, clean } = cleanup;
  const busy = measuring || check.isPending || clean.isPending;
  const folders = project.artifacts
    .map((artifact) => ({
      project,
      path: artifact.path,
      bytes: size?.artifacts.find((a) => a.path === artifact.path)?.bytes ?? 0,
    }))
    .filter((folder) => folder.bytes > 0)
    .sort((a, b) => b.bytes - a.bytes);
  const chosen = folders.filter((folder) => !unchecked.has(folder.path));

  const start = () => {
    if (busy || chosen.length === 0) return;
    setStayed([]);
    check.mutate(chosen, {
      onSuccess: (result) => {
        if (result.cancelled) toast("Checking was cancelled. Nothing was moved.");
        else if (result.move.length === 0) {
          setStayed(result.stay);
          toast.warning("None of these folders can be moved.");
        } else setReview(result);
      },
    });
  };

  const confirm = (confirmed: CleanupReview<Project>) => {
    clean.mutate(confirmed.move, {
      onSuccess: (outcome) => {
        setStayed([...confirmed.stay, ...outcome.failed]);
        const done = `Moved ${pluralize(outcome.moved.length, "build folder")} to the ${TRASH_NAME}, freeing ${formatBytes(outcome.freedBytes)}`;
        if (outcome.cancelled) toast(`${done}. Then it was cancelled.`);
        else if (outcome.failed.length > 0) toast.warning(`${done}. Some couldn't be moved.`);
        else toast.success(done);
        onMeasure();
      },
    });
  };

  return (
    <Panel title="Cleanup">
      {project.artifacts.length === 0 ? (
        <p className="text-small text-muted-foreground">This project has no build folders.</p>
      ) : size === null ? (
        <p className="text-small text-muted-foreground">
          Measure the project first, so DevLab knows how large its build folders are.
        </p>
      ) : folders.length === 0 ? (
        <p className="text-small text-muted-foreground">Its build folders are empty or gone.</p>
      ) : (
        <>
          <p className="text-small text-muted-foreground">
            Build folders can be made again by building the project or installing its packages. They
            move to the {TRASH_NAME}, so they can be put back.
          </p>
          <ul aria-label="Build folders" className="flex flex-col gap-1 text-small">
            {folders.map((folder) => (
              <li key={folder.path} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="accent-primary"
                  aria-label={`Clean up ${folder.path}`}
                  checked={!unchecked.has(folder.path)}
                  disabled={busy}
                  onChange={(event) => {
                    const next = new Set(unchecked);
                    if (event.target.checked) next.delete(folder.path);
                    else next.add(folder.path);
                    setUnchecked(next);
                  }}
                />
                <span className="min-w-0 flex-1 truncate font-mono">{folder.path}</span>
                <span className="text-muted-foreground tabular-nums">
                  {formatBytes(folder.bytes)}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-end gap-2">
            {check.isPending || clean.isPending ? (
              <span role="status" className="text-small text-muted-foreground">
                {check.isPending ? "Checking…" : "Moving…"}
              </span>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              aria-disabled={busy || chosen.length === 0}
              onClick={start}
            >
              <Trash2 aria-hidden />
              Clean up {pluralize(chosen.length, "folder")}…
            </Button>
          </div>
        </>
      )}
      {stayed.length > 0 ? (
        <div role="alert" className="rounded-md border border-destructive/40 p-2 text-small">
          <p className="font-medium">These stayed where they are:</p>
          <ul className="mt-1 list-disc pl-5">
            {stayed.map(({ path, reason }) => (
              <li key={path}>
                {path}: {reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {review ? (
        <CleanupConfirm
          review={review}
          onConfirm={() => {
            confirm(review);
          }}
          onClose={() => {
            setReview(null);
          }}
        />
      ) : null}
    </Panel>
  );
}
