import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { useUnsavedWork } from "@/lib/hooks/useUnsavedWork";
import {
  cancelCreation,
  createProject,
  onToolOutput,
  type Leftover,
  type NewProject,
} from "@/lib/ipc/scaffold";
import { queryKeys } from "@/lib/queryKeys";
import { useRefreshStore } from "@/lib/stores/refresh";
import { toastError } from "@/lib/utils/toast";
import { importCreated } from "./api";
import { LeftoverPanel } from "./LeftoverPanel";

type State =
  | { kind: "running"; cancelling: boolean }
  /** It's in its folder, and is being added to DevLab. */
  | { kind: "importing"; path: string }
  | { kind: "importFailed"; path: string; message: string }
  | { kind: "failed"; message: string; detail: string | null; leftover: Leftover | null }
  | { kind: "done"; projectId: string };

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export interface CreationViewProps {
  project: NewProject;
  workspaceId: string;
  /** Back to the form. */
  onBack: () => void;
}

/** Starts creating the project when it's mounted. Shows the output and the result. */
export function CreationView({ project, workspaceId, onBack }: CreationViewProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [state, setState] = useState<State>({ kind: "running", cancelling: false });
  const [lines, setLines] = useState<readonly string[]>([]);
  const started = useRef(false);
  const running = state.kind === "running" || state.kind === "importing";
  const blocker = useUnsavedWork(running ? project.name : null);

  const addToDevLab = useCallback(
    async (path: string) => {
      setState({ kind: "importing", path });
      try {
        const projectId = await importCreated({ path, rootId: project.rootId, workspaceId });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }),
          queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.list }),
          queryClient.invalidateQueries({ queryKey: queryKeys.scanRoots.list }),
        ]);
        useRefreshStore.getState().requestRefresh(); // its activity
        setState({ kind: "done", projectId });
      } catch (error) {
        setState({ kind: "importFailed", path, message: messageOf(error) });
      }
    },
    [project.rootId, queryClient, workspaceId],
  );

  useEffect(() => {
    // Effects run twice in development, but the project must only be created once.
    if (started.current) return;
    started.current = true;
    const run = async () => {
      const stop = await onToolOutput((line) => {
        setLines((current) => [...current, line]);
      });
      try {
        const { path, error, leftover } = await createProject(project);
        if (path !== null) {
          await addToDevLab(path);
          return;
        }
        setState({
          kind: "failed",
          message: error?.message ?? "The project wasn't created.",
          detail: error?.detail ?? null,
          leftover,
        });
      } finally {
        stop();
      }
    };
    run().catch((error: unknown) => {
      setState({ kind: "failed", message: messageOf(error), detail: null, leftover: null });
    });
  }, [addToDevLab, project]);

  useEffect(() => {
    // Here, so that leaving this page isn't blocked any more.
    if (state.kind !== "done") return;
    toast.success(`Created ${project.name}`);
    void navigate({ to: "/projects/$projectId", params: { projectId: state.projectId } });
  }, [navigate, project.name, state]);

  const cancel = () => {
    if (state.kind !== "running" || state.cancelling) return;
    setState({ kind: "running", cancelling: true });
    cancelCreation().catch((error: unknown) => {
      toastError("Couldn't cancel", error);
      setState((current) =>
        current.kind === "running" ? { kind: "running", cancelling: false } : current,
      );
    });
  };

  return (
    <section aria-label={`Creating ${project.name}`} className="flex max-w-3xl flex-col gap-3 p-4">
      {running ? (
        <div className="flex items-center gap-3">
          <p role="status" className="flex-1 text-body">
            {state.kind === "importing"
              ? "Adding the project to DevLab…"
              : state.cancelling
                ? "Cancelling…"
                : `Creating ${project.name}…`}
          </p>
          {state.kind === "running" ? (
            <Button variant="outline" size="sm" aria-disabled={state.cancelling} onClick={cancel}>
              Cancel
            </Button>
          ) : null}
        </div>
      ) : null}

      {state.kind === "importFailed" ? (
        <Problem title="The project was created, but couldn't be added to DevLab">
          <p>{state.message}</p>
          <p className="font-mono text-caption">{state.path}</p>
          <div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void addToDevLab(state.path);
              }}
            >
              Try to add it again
            </Button>
          </div>
        </Problem>
      ) : null}

      {state.kind === "failed" ? (
        <Problem title="The project wasn't created">
          <p>{state.message}</p>
          {state.detail === null ? null : <p className="font-mono text-caption">{state.detail}</p>}
          <p>Nothing was added to the folder that you chose.</p>
          {state.leftover ? (
            <LeftoverPanel
              leftover={state.leftover}
              onTrashed={() => {
                setState({ ...state, leftover: null });
              }}
            />
          ) : null}
          <div>
            <Button variant="outline" size="sm" onClick={onBack}>
              Back to the form
            </Button>
          </div>
        </Problem>
      ) : null}

      {lines.length > 0 ? (
        <div
          role="log"
          aria-label="Output of the tool"
          // Focusable, so it also scrolls with the keyboard.
          tabIndex={0}
          className="max-h-80 overflow-y-auto rounded-md border bg-muted/40 p-2 font-mono text-caption outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {lines.map((line, index) => (
            <p key={index} className="wrap-anywhere whitespace-pre-wrap">
              {line}
            </p>
          ))}
        </div>
      ) : null}

      {blocker.status === "blocked" && running ? (
        <ConfirmDialog
          title="Stop creating the project?"
          confirmLabel="Stop"
          onConfirm={() => {
            cancel();
            blocker.reset(); // stays here, to show what is left
          }}
          onClose={() => {
            blocker.reset();
          }}
        >
          <p>
            {project.name} isn&apos;t finished yet. If you stop it, DevLab stays on this page and
            shows what is left.
          </p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}

function Problem({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-small"
    >
      <TriangleAlert className="size-4 shrink-0 text-destructive" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-2 wrap-anywhere">
        <h2 className="font-medium">{title}</h2>
        {children}
      </div>
    </div>
  );
}
