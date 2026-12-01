import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { Project } from "@/core/types";
import { useLauncher } from "@/features/launch";
import type { ApplySource } from "@/features/library";
import type { NewProject } from "@/lib/ipc/scaffold";
import { CreationView } from "./CreationView";
import { GitStep } from "./GitStep";
import { KitStep } from "./KitStep";

/** What the user confirmed, besides the project itself. */
export interface Afterwards {
  /** What to show, and then apply. Null if nothing was chosen. */
  source: ApplySource | null;
  /** Create a repository, and show the first commit. */
  git: boolean;
  openEditor: boolean;
}

/** The new project, and the basic files that came from its tool. */
interface Created {
  project: Project;
  kept: string[];
}

type Stage = { kind: "creating" } | (Created & { kind: "kit" | "git" | "opening" });

export interface NewProjectStepsProps {
  project: NewProject;
  workspaceId: string;
  afterwards: Afterwards;
  /** Back to the form, if the project wasn't created. */
  onBack: () => void;
}

/** Creates the project. Then the library, git and the editor, if they were chosen. */
export function NewProjectSteps(props: NewProjectStepsProps) {
  const { project, workspaceId, afterwards, onBack } = props;
  const navigate = useNavigate();
  const launcher = useLauncher();
  const [stage, setStage] = useState<Stage>({ kind: "creating" });

  /** The message comes last. Before that, it would cover the buttons of the other steps. */
  const open = ({ project: created, kept }: Created) => {
    toast.success(
      `Created ${created.name}`,
      kept.length > 0 ? { description: `From its tool: ${kept.join(", ")}` } : undefined,
    );
    if (afterwards.openEditor) launcher.openEditor(created);
    setStage({ kind: "opening", project: created, kept });
  };
  /** Last, so that the commit also has the files from the library. */
  const showGit = (created: Created) => {
    if (afterwards.git) setStage({ ...created, kind: "git" });
    else open(created);
  };

  // Only after everything else is gone. The kit preview asks before its page is left, and
  // it would also ask right after the files were written.
  const opening = stage.kind === "opening" ? stage.project.id : null;
  useEffect(() => {
    if (opening === null) return;
    void navigate({ to: "/projects/$projectId", params: { projectId: opening } });
  }, [navigate, opening]);

  switch (stage.kind) {
    case "creating":
      return (
        <CreationView
          project={project}
          workspaceId={workspaceId}
          onCreated={(created, kept) => {
            const next = { project: created, kept };
            if (afterwards.source) setStage({ ...next, kind: "kit" });
            else showGit(next);
          }}
          onBack={onBack}
        />
      );
    case "kit":
      return afterwards.source ? (
        <KitStep
          project={stage.project}
          source={afterwards.source}
          skipLabel={afterwards.git ? "Skip this step" : "Skip and open the project"}
          onDone={() => {
            showGit(stage);
          }}
        />
      ) : null;
    case "git":
      return (
        <GitStep
          project={stage.project}
          onDone={() => {
            open(stage);
          }}
        />
      );
    case "opening":
      return null;
  }
}
