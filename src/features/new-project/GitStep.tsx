import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import type { Project } from "@/core/types";
import { getChanges, initRepository } from "@/lib/ipc/gitChanges";
import { queryKeys } from "@/lib/queryKeys";
import { FirstCommitForm } from "./FirstCommitForm";

export interface GitStepProps {
  project: Project;
  /** Opens the project, also without a repository or a commit. */
  onDone: () => void;
}

/**
 * Creates the repository of a new project, which the user confirmed with the plan. Then it
 * shows the first commit. Nothing is staged or committed before it's confirmed.
 */
export function GitStep({ project, onDone }: GitStepProps) {
  const { path, name } = project;
  const queryClient = useQueryClient();
  const queryKey = queryKeys.git.changes(path);
  const init = useMutation({
    mutationFn: () => initRepository(path),
    // It may have been read before, without a repository.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.git.repo(path) }),
  });
  const changes = useQuery({
    queryKey,
    queryFn: () => getChanges(path),
    enabled: init.isSuccess,
    staleTime: 0,
  });

  const { mutate } = init;
  const started = useRef(false);
  useEffect(() => {
    // Effects run twice in development.
    if (started.current) return;
    started.current = true;
    mutate();
  }, [mutate]);

  if (init.isError || changes.isError) {
    const error = init.error ?? changes.error;
    return (
      <div role="alert" className="flex max-w-2xl flex-col items-start gap-3 p-4">
        <h2 className="text-title">
          {init.isError
            ? `${name} was created, but without a Git repository`
            : `${name} has a Git repository, but its files couldn't be listed`}
        </h2>
        <p className="text-small wrap-anywhere">{error?.message}</p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (init.isError) mutate();
              else void changes.refetch();
            }}
          >
            Try again
          </Button>
          <Button variant="outline" size="sm" onClick={onDone}>
            Open the project
          </Button>
        </div>
      </div>
    );
  }
  if (!changes.data) {
    return (
      <p role="status" className="p-4 text-body">
        Creating a Git repository for {name}…
      </p>
    );
  }
  return (
    <FirstCommitForm
      project={project}
      changes={changes.data}
      reading={changes.isFetching}
      onRefresh={() => void changes.refetch()}
      onDone={onDone}
    />
  );
}
