import { FolderOpen, FolderPlus, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LibraryState } from "@/lib/ipc/library";
import { useFolderAction } from "./useLibrary";

export interface SetupPanelProps {
  /** A library that can't be used now, or null if none was chosen. */
  library: LibraryState | null;
}

/** Creates a library or opens an existing one. Both open a native dialog. */
export function SetupPanel({ library }: SetupPanelProps) {
  const folder = useFolderAction();
  return (
    <section aria-labelledby="library-setup" className="flex max-w-xl flex-col gap-4 p-4">
      {library?.problem ? (
        <div
          role="alert"
          className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-small"
        >
          <TriangleAlert
            className="size-4 shrink-0 text-amber-700 dark:text-amber-400"
            aria-hidden
          />
          <div className="flex min-w-0 flex-col gap-1">
            <p>Your library can't be used: {library.problem.message}</p>
            <p className="font-mono text-caption break-all">{library.path}</p>
            <p>If it's on a drive that isn't connected, connect it and choose Refresh.</p>
          </div>
        </div>
      ) : null}
      <div className="flex flex-col gap-1">
        <h2 id="library-setup" className="text-title">
          Set up your library
        </h2>
        <p className="text-small text-muted-foreground">
          The library is a folder for your AI rules, prompts and templates. It's also a git
          repository, so you can see the history of each file and share it. It can't be in a scan
          root or contain one: Documents is a good place.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={folder.isPending}
          onClick={() => {
            folder.mutate("create");
          }}
        >
          <FolderPlus aria-hidden />
          Create in an empty folder…
        </Button>
        <Button
          variant="outline"
          disabled={folder.isPending}
          onClick={() => {
            folder.mutate("choose");
          }}
        >
          <FolderOpen aria-hidden />
          Open a library…
        </Button>
      </div>
      <p className="text-caption text-muted-foreground">
        Opening a library changes nothing in it, and nothing in it runs. Only open one if you know
        where it came from.
      </p>
    </section>
  );
}
