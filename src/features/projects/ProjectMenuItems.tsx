import type { MenuParts } from "@/components/common/menuParts";
import type { Project } from "@/core/types";
import { pluralize } from "@/lib/utils/format";

export interface ProjectActions {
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
  const what = targets.length > 1 ? ` ${pluralize(targets.length, "project")}` : "";
  return (
    <>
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
