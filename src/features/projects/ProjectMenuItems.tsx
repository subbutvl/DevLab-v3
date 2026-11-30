import type { MenuParts } from "@/components/common/menuParts";
import type { Project } from "@/core/types";
import { pluralize } from "@/lib/utils/format";
import { REVEAL_LABEL } from "@/lib/utils/platform";
import { whyUnavailable } from "./unavailable";

export interface ProjectActions {
  /** For example "Open in VS Code". */
  editorLabel: (project: Project) => string;
  terminalLabel: string;
  openEditor: (project: Project) => void;
  /** Opens a dialog to choose the editor for this project. */
  openWith: (project: Project) => void;
  openTerminal: (project: Project) => void;
  reveal: (project: Project) => void;
  copyPath: (project: Project) => void;
  refresh: (project: Project) => void;
  /** Each opens a dialog that lists what will change. */
  move: (projects: Project[]) => void;
  remove: (projects: Project[]) => void;
}

export interface ProjectMenuItemsProps {
  parts: MenuParts;
  project: Project;
  /** What Move and Remove apply to: the whole selection if this row is part of it. */
  targets: Project[];
  actions: ProjectActions;
}

/** The same actions for the ⋯ menu and the right-click menu. */
export function ProjectMenuItems({ parts, project, targets, actions }: ProjectMenuItemsProps) {
  const { Item, Separator } = parts;
  const canOpen = whyUnavailable(project) === null;
  const open = [
    { label: actions.editorLabel(project), run: actions.openEditor },
    { label: "Open with…", run: actions.openWith },
    { label: actions.terminalLabel, run: actions.openTerminal },
    { label: REVEAL_LABEL, run: actions.reveal },
  ];
  const what = targets.length > 1 ? ` ${pluralize(targets.length, "project")}` : "";
  return (
    <>
      {open.map(({ label, run }) => (
        <Item
          key={label}
          disabled={!canOpen}
          onSelect={() => {
            run(project);
          }}
        >
          {label}
        </Item>
      ))}
      <Separator />
      <Item
        onSelect={() => {
          actions.copyPath(project);
        }}
      >
        Copy path
      </Item>
      <Item
        disabled={project.rootId === null}
        onSelect={() => {
          actions.refresh(project);
        }}
      >
        {project.rootId === null ? "Refresh (scan root removed)" : "Refresh"}
      </Item>
      <Item
        onSelect={() => {
          actions.move(targets);
        }}
      >
        Move{what} to…
      </Item>
      <Separator />
      <Item
        variant="destructive"
        onSelect={() => {
          actions.remove(targets);
        }}
      >
        Remove{what} from DevLab…
      </Item>
    </>
  );
}
