import { TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { SegmentedControl } from "@/components/common/SegmentedControl";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { applyProblem, type ApplyMode, type ApplyOutcome, type Preview } from "@/core/kits/apply";
import { MANIFEST_PATH } from "@/core/kits/manifest";
import { defaultChoice, type Choice } from "@/core/kits/plan";
import type { Project } from "@/core/types";
import { getLibraryRemote, type LibraryState } from "@/lib/ipc/library";
import { pluralize } from "@/lib/utils/format";
import { useUnsavedWork } from "@/lib/hooks/useUnsavedWork";
import { ApplyConfirm } from "./ApplyConfirm";
import { PlanFilePane } from "./PlanFilePane";
import { PlanList } from "./PlanList";
import { placeholderValues, useApplyKit, type ApplySource } from "./useKits";

/** What would be lost, or must not be interrupted. */
export type ApplyWork = "none" | "merging" | "writing";

export interface ApplyPreviewProps {
  source: ApplySource;
  library: LibraryState;
  project: Project;
  /** Give each one its own `key`. */
  preview: Preview;
  onWorkChange: (work: ApplyWork) => void;
  /** Asks first if something would be lost. */
  onRefresh: () => void;
  onClose: () => void;
}

type Problem = { title: string; lines: string[] };

/** Every file of the kit or update, with a choice for each one. Nothing is written before the end. */
export function ApplyPreview(props: ApplyPreviewProps) {
  const { source, library, project, preview, onWorkChange, onRefresh, onClose } = props;
  const { kit, kitOf, isUpdate } = source;
  const { files, manifest } = preview;
  const apply = useApplyKit(project);
  const [choices, setChoices] = useState<(Choice | null)[]>(() => files.map(defaultChoice));
  const [mode, setMode] = useState<ApplyMode>(
    // Updated files stay tracked.
    manifest.kind === "problem" && !isUpdate ? "copy" : "track",
  );
  const [selected, setSelected] = useState(() =>
    Math.max(
      files.findIndex((file) => defaultChoice(file) === null),
      0,
    ),
  );
  /** MCP settings that the user asked to see. */
  const [shown, setShown] = useState<ReadonlySet<number>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const merging = useMemo(() => choices.some((choice) => choice?.type === "merge"), [choices]);
  // Merged text is only kept here. While it's written, it's too late to leave.
  const blocker = useUnsavedWork(merging || busy ? `${kit.name} for ${project.name}` : null);

  useEffect(() => {
    onWorkChange(busy ? "writing" : merging ? "merging" : "none");
    return () => {
      onWorkChange("none");
    };
  }, [busy, merging, onWorkChange]);

  const notReady = applyProblem(preview, choices, mode);
  const file = files[selected];

  const finish = (outcome: ApplyOutcome) => {
    if (outcome.kind === "changed") {
      setProblem({
        title: "Nothing was written",
        lines: ["The library or the project changed since you looked. Check the files again."],
      });
      return;
    }
    const { written, failed, manifestProblem, tracked } = outcome;
    if (failed === null && manifestProblem === null) {
      const title = isUpdate ? `Updated ${project.name}` : `Applied ${kit.name} to ${project.name}`;
      toast.success(title, {
        description:
          `${pluralize(written.length, "file")} written` +
          (mode === "track" ? `, ${pluralize(tracked, "file")} tracked` : ""),
      });
      onClose();
      return;
    }
    setProblem({
      title: failed ? "Not every file was written" : "The files were written, but not tracked",
      lines: [
        ...(failed ? [`${failed.path}: ${failed.message}`] : []),
        ...(manifestProblem === null ? [] : [`${MANIFEST_PATH}: ${manifestProblem}`]),
        written.length > 0 ? `Written: ${written.join(", ")}` : "No file was written.",
      ],
    });
  };

  const run = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const { url } = mode === "track" ? await getLibraryRemote() : { url: null };
      const outcome = await apply({
        kit,
        kitOf,
        library: { name: library.name, remote: url },
        values: placeholderValues(project),
        preview,
        choices,
        mode,
      });
      setBusy(false);
      finish(outcome);
    } catch (error) {
      setBusy(false);
      setProblem({
        title: isUpdate ? "Couldn't update the files" : "Couldn't apply the kit",
        lines: [error instanceof Error ? error.message : String(error)],
      });
    }
  };

  return (
    <>
      <div className="flex min-h-0 flex-1">
        <div className="flex w-2/5 min-w-72 shrink-0 flex-col border-r">
          <PlanList files={files} choices={choices} selected={selected} onSelect={setSelected} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          {file ? (
            <PlanFilePane
              key={selected}
              file={file}
              choice={choices[selected] ?? null}
              shown={shown.has(selected)}
              onShow={() => {
                setShown(new Set([...shown, selected]));
              }}
              onChoose={(choice) => {
                if (busy || problem) return;
                setChoices(choices.map((other, index) => (index === selected ? choice : other)));
              }}
            />
          ) : null}
        </div>
      </div>

      {problem ? (
        <div
          role="alert"
          className="flex items-start gap-2 border-t border-destructive/40 bg-destructive/5 px-3 py-2 text-small"
        >
          <TriangleAlert className="size-4 shrink-0 text-destructive" aria-hidden />
          <div className="max-h-28 min-w-0 flex-1 overflow-y-auto">
            <p className="font-medium">{problem.title}</p>
            {problem.lines.map((line, index) => (
              <p key={index} className="wrap-anywhere">
                {line}
              </p>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={onRefresh}>
            Check again
          </Button>
        </div>
      ) : null}

      <div className="flex min-h-11 flex-wrap items-center gap-2 border-t px-3 py-1.5">
        {isUpdate ? null : (
          <SegmentedControl<ApplyMode>
            label="After applying"
            options={[
              { value: "track", label: "Track" },
              { value: "copy", label: "Copy" },
            ]}
            value={mode}
            onChange={(next) => {
              if (!busy && !problem) setMode(next);
            }}
          />
        )}
        <p className="min-w-0 flex-1 text-caption text-muted-foreground">
          {isUpdate
            ? `Also updates ${MANIFEST_PATH}.`
            : mode === "track"
              ? `Links the files to the library in ${MANIFEST_PATH}.`
              : "Only copies the files. They aren't linked to the library."}
        </p>
        <p role="status" className="text-small text-muted-foreground">
          {busy ? (isUpdate ? "Updating…" : "Applying…") : notReady}
        </p>
        <Button
          size="sm"
          disabled={notReady !== null || busy || problem !== null}
          onClick={() => {
            setConfirming(true);
          }}
        >
          {isUpdate ? "Update…" : "Apply…"}
        </Button>
      </div>

      {confirming ? (
        <ApplyConfirm
          projectName={project.name}
          preview={preview}
          choices={choices}
          mode={mode}
          isUpdate={isUpdate}
          onConfirm={() => void run()}
          onClose={() => {
            setConfirming(false);
          }}
        />
      ) : null}
      {blocker.status === "blocked" && !busy ? (
        <ConfirmDialog
          title="Discard your choices?"
          confirmLabel="Discard"
          onConfirm={() => {
            blocker.proceed();
          }}
          onClose={() => {
            blocker.reset();
          }}
        >
          <p>Nothing is written yet. What you merged is lost if you leave.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
