import { ArrowLeft } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Button } from "@/components/ui/button";
import type { Project } from "@/core/types";
import type { LibraryState } from "@/lib/ipc/library";
import { LibraryLoading } from "../LibraryGate";
import { ApplyPreview, type ApplyWork } from "./ApplyPreview";
import { ProjectPicker } from "./ProjectPicker";
import { usePreview, type ApplySource } from "./useKits";

export interface ApplyViewProps {
  source: ApplySource;
  library: LibraryState;
  /** Otherwise, the user chooses one. */
  project?: Project;
  /** Where `onClose` goes. */
  backLabel?: string;
  onClose: () => void;
}

/**
 * Shows what applying a kit or updates would do, after choosing a project if needed
 * (SPEC-phase-3.md §6 and §7).
 */
export function ApplyView(props: ApplyViewProps) {
  const { source, library, project: fixed, backLabel, onClose } = props;
  // As they were at the start: a refresh must not change what is being confirmed.
  const [{ kit, isUpdate, ...rest }] = useState(source);
  const [project, setProject] = useState<Project | null>(fixed ?? null);
  const title = isUpdate ? kit.name : `Apply “${kit.name}”`;
  const [work, setWork] = useState<ApplyWork>("none");
  /** What to do once the user agrees to lose what they merged. */
  const [leaving, setLeaving] = useState<{ go: () => void } | null>(null);
  const leave = (go: () => void) => {
    if (work === "merging") setLeaving({ go });
    else if (work === "none") go();
  };
  return (
    <section aria-label={title} className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-11 items-center gap-2 border-b px-3 py-1.5">
        <Button
          variant="ghost"
          size="sm"
          disabled={work === "writing"}
          onClick={() => {
            leave(onClose);
          }}
        >
          <ArrowLeft aria-hidden />
          {backLabel ?? (isUpdate ? "Back to AI Context" : "Back to kits")}
        </Button>
        <h2 className="min-w-0 flex-1 truncate text-small font-medium">
          {project && !isUpdate ? `${title} to ${project.name}` : title}
        </h2>
        {project && !fixed ? (
          <Button
            variant="outline"
            size="sm"
            disabled={work === "writing"}
            onClick={() => {
              leave(() => {
                setProject(null);
              });
            }}
          >
            Another project…
          </Button>
        ) : null}
      </div>
      {project ? (
        <Preview
          key={project.id}
          source={{ kit, isUpdate, ...rest }}
          library={library}
          project={project}
          onWorkChange={setWork}
          onLeave={leave}
          onClose={onClose}
        />
      ) : (
        <ProjectPicker onSelect={setProject} />
      )}
      {leaving ? (
        <ConfirmDialog
          title="Discard your choices?"
          confirmLabel="Discard"
          onConfirm={leaving.go}
          onClose={() => {
            setLeaving(null);
          }}
        >
          <p>Nothing is written yet. What you merged is lost.</p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}

interface PreviewProps extends Omit<ApplyViewProps, "backLabel"> {
  project: Project;
  onWorkChange: (work: ApplyWork) => void;
  /** Asks first if something would be lost. */
  onLeave: (go: () => void) => void;
}

function Preview(props: PreviewProps) {
  const { source, library, project, onWorkChange, onLeave, onClose } = props;
  const preview = usePreview(source, project);
  let content: ReactNode;
  if (preview.isError) {
    content = (
      <ErrorPanel
        title="Couldn't read the files"
        error={preview.error}
        onRetry={() => void preview.refetch()}
      />
    );
  } else if (!preview.data || preview.isFetching) {
    // Not even the last one: it must never be confirmed.
    content = <LibraryLoading />;
  } else {
    content = (
      <ApplyPreview
        // Choices only count for exactly what was shown.
        key={preview.dataUpdatedAt}
        source={source}
        library={library}
        project={project}
        preview={preview.data}
        onWorkChange={onWorkChange}
        onRefresh={() => {
          onLeave(() => void preview.refetch());
        }}
        onClose={onClose}
      />
    );
  }
  return content;
}
