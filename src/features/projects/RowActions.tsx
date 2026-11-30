import { Code, FolderOpen, SquareTerminal, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Project } from "@/core/types";
import { REVEAL_LABEL } from "@/lib/utils/platform";
import type { ProjectActions } from "./ProjectMenuItems";
import { whyUnavailable } from "./unavailable";

export interface RowActionsProps {
  project: Project;
  actions: ProjectActions;
  /** 0 for the row in the tab order, otherwise -1. */
  tabIndex: number;
}

/** Open in editor, terminal and file manager. Always visible (DESIGN-SYSTEM.md → Table). */
export function RowActions({ project, actions, tabIndex }: RowActionsProps) {
  const reason = whyUnavailable(project);
  const buttons: { icon: LucideIcon; label: string; run: (project: Project) => void }[] = [
    { icon: Code, label: actions.editorLabel(project), run: actions.openEditor },
    { icon: SquareTerminal, label: actions.terminalLabel, run: actions.openTerminal },
    { icon: FolderOpen, label: REVEAL_LABEL, run: actions.reveal },
  ];

  return buttons.map(({ icon: Icon, label, run }) => (
    <Button
      key={label}
      variant="ghost"
      size="icon-xs"
      tabIndex={tabIndex}
      disabled={reason !== null}
      title={reason ?? label}
      aria-label={`${label}: ${project.name}`}
      onClick={() => {
        run(project);
      }}
    >
      <Icon aria-hidden />
    </Button>
  ));
}
