import { Button } from "@/components/ui/button";
import type { Project } from "@/core/types";
import { ApplyView, LibraryLoading, useLibraryState, type ApplySource } from "@/features/library";

export interface KitStepProps {
  project: Project;
  source: ApplySource;
  skipLabel: string;
  /** The next step, also if nothing was applied. */
  onDone: () => void;
}

/** The project exists already. This shows the chosen files before any of them is written. */
export function KitStep({ project, source, skipLabel, onDone }: KitStepProps) {
  const library = useLibraryState();

  if (library.data && !library.data.problem) {
    return (
      <ApplyView
        source={source}
        library={library.data}
        project={project}
        backLabel={skipLabel}
        onClose={onDone}
      />
    );
  }
  if (library.data === undefined && !library.isError) return <LibraryLoading />;
  const problem = library.data?.problem?.message ?? library.error?.message;
  return (
    <div role="alert" className="flex max-w-2xl flex-col items-start gap-3 p-4">
      <h2 className="text-title">{project.name} was created, but the library can&apos;t be used</h2>
      <p className="text-small wrap-anywhere">{problem ?? "There is no library any more."}</p>
      <p className="text-small text-muted-foreground">
        Nothing from the library was added to the project.
      </p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={() => void library.refetch()}>
          Check again
        </Button>
        <Button variant="outline" size="sm" onClick={onDone}>
          Continue without it
        </Button>
      </div>
    </div>
  );
}
