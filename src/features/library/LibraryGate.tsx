import type { ReactNode } from "react";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import type { LibraryState } from "@/lib/ipc/library";
import { SetupPanel } from "./SetupPanel";
import { useLibraryState } from "./useLibrary";

export interface LibraryGateProps {
  /** Only used with a library that works. */
  children: (library: LibraryState) => ReactNode;
}

/** Shows how to set up the library if there is none, or if it can't be used. */
export function LibraryGate({ children }: LibraryGateProps) {
  const state = useLibraryState();
  if (state.isError) {
    return (
      <ErrorPanel
        title="Couldn't read the library"
        error={state.error}
        onRetry={() => void state.refetch()}
      />
    );
  }
  if (state.data === undefined) return <LibraryLoading />;
  if (state.data === null || state.data.problem) return <SetupPanel library={state.data} />;
  return children(state.data);
}

export function LibraryLoading() {
  return (
    <div role="status" aria-label="Loading the library" className="p-4">
      <div className="h-40 w-80 animate-pulse rounded-lg bg-muted" />
    </div>
  );
}
