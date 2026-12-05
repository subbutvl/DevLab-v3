import { useState, type SyntheticEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Bucket } from "@/core/health/triage";
import type { Project } from "@/core/types";
import type { ArchivePlan } from "@/lib/ipc/archive";
import { toAppError } from "@/lib/ipc/errors";
import { ArchiveConfirm } from "./ArchiveConfirm";
import { archiveRequest, useArchiveFolder, type useArchive } from "./archiveQueries";
import { ArchiveRunning } from "./ArchiveRunning";

type Way = "mark" | "move" | "zip";

const WAYS: readonly { value: Way; label: string; hint: string }[] = [
  {
    value: "mark",
    label: "Mark as archived",
    hint: "Only DevLab's list changes. The folder stays where it is.",
  },
  {
    value: "move",
    label: "Move to the archive folder",
    hint: "The folder is moved there, on the same drive. Nothing is copied.",
  },
  {
    value: "zip",
    label: "Zip and move to the archive folder",
    hint: "A zip is written there and checked. Then the folder goes to the trash.",
  },
];

export interface ArchiveDialogProps {
  project: Project;
  bucket: Bucket;
  archive: ReturnType<typeof useArchive>;
  onClose: () => void;
}

/** Archives one project in one of three ways (SPEC-phase-7.md §8). Mount it to open it. */
export function ArchiveDialog({ project, bucket, archive, onClose }: ArchiveDialogProps) {
  const { folder, choose } = useArchiveFolder();
  const [way, setWay] = useState<Way>("mark");
  const [includeBuild, setIncludeBuild] = useState(false);
  const [plan, setPlan] = useState<ArchivePlan | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const archiveFolder = folder.data ?? null;
  const needsFolder = way !== "mark" && archiveFolder === null;
  const busy = archive.check.isPending || archive.mark.isPending;

  if (archive.run.isPending) {
    return (
      <ArchiveRunning
        name={project.name}
        zip={way === "zip"}
        progress={archive.progress}
        onCancel={archive.cancel}
      />
    );
  }
  if (plan !== null) {
    return (
      <ArchiveConfirm
        project={project}
        plan={plan}
        onClose={() => {
          setPlan(null);
        }}
        onConfirm={() => {
          const request = archiveRequest(project, plan.kind, includeBuild);
          archive.run.mutate(
            { project, request, plan },
            {
              onSuccess: (done) => {
                toast.success(`Archived ${project.name}`, { description: done.path });
                onClose();
              },
              onError: (error) => {
                setProblem(error);
              },
            },
          );
        }}
      />
    );
  }

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (busy || needsFolder) return;
    setProblem(null);
    if (way === "mark") {
      archive.mark.mutate(project, {
        onSuccess: () => {
          toast.success(`Marked ${project.name} as archived`);
          onClose();
        },
      });
      return;
    }
    archive.check.mutate(archiveRequest(project, way, includeBuild), {
      onSuccess: setPlan,
      onError: setProblem,
    });
  };

  const error = problem === null ? null : toAppError(problem);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-120">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle className="text-title">Archive {project.name}</DialogTitle>
            <DialogDescription className="text-small">
              {bucket === "at-risk"
                ? "It has work that exists only here. Moving or zipping keeps it, but only on this computer."
                : "Archiving is never automatic. A moved folder or a zip can be opened again by hand."}
            </DialogDescription>
          </DialogHeader>
          <fieldset className="flex flex-col gap-1">
            <legend className="sr-only">How</legend>
            {WAYS.map((option) => (
              <label
                key={option.value}
                className="flex gap-2 rounded-md px-2 py-1.5 text-body has-checked:bg-muted"
              >
                <input
                  type="radio"
                  name="way"
                  className="mt-0.5 accent-primary"
                  checked={way === option.value}
                  onChange={() => {
                    setWay(option.value);
                    setProblem(null);
                  }}
                />
                <span className="flex flex-col">
                  {option.label}
                  <span className="text-small text-muted-foreground">{option.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {way === "zip" ? (
            <label className="flex items-center gap-2 px-2 text-small">
              <input
                type="checkbox"
                className="accent-primary"
                checked={includeBuild}
                onChange={(event) => {
                  setIncludeBuild(event.target.checked);
                }}
              />
              Include build folders
            </label>
          ) : null}
          {way === "mark" ? null : (
            <div className="flex items-center gap-2 px-2 text-small">
              <span className="min-w-0 flex-1">
                Archive folder:{" "}
                <span className="font-mono break-all">{archiveFolder ?? "not chosen yet"}</span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={choose.isPending}
                onClick={() => {
                  choose.mutate();
                }}
              >
                Choose…
              </Button>
            </div>
          )}
          {error ? (
            <div role="alert" className="rounded-md border border-destructive/40 p-3 text-small">
              <p className="font-medium">{error.message}</p>
              {error.detail ? (
                <pre className="mt-1 max-h-32 overflow-auto font-mono whitespace-pre-wrap">
                  {error.detail}
                </pre>
              ) : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              aria-disabled={busy || needsFolder}
              title={needsFolder ? "Choose an archive folder first" : undefined}
            >
              {way === "mark" ? "Mark as archived" : "Check…"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
