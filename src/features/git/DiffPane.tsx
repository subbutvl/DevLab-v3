import type { ReactNode } from "react";
import type { ChangeItem } from "@/core/git/changes";
import { GROUP_LABELS } from "./changeLabels";
import { DiffView } from "./DiffView";
import { useDiff } from "./queries";

export interface DiffPaneProps {
  projectPath: string;
  item: ChangeItem;
  /** Offered when DevLab can't show or change the file. */
  handOff: ReactNode;
}

/** The diff of one changed file. */
export function DiffPane({ projectPath, item, handOff }: DiffPaneProps) {
  return (
    <DiffView
      path={item.path}
      original={item.original}
      note={GROUP_LABELS[item.group]}
      id={item.key}
      query={useDiff(projectPath, item)}
      blocked={item.blocked}
      handOff={handOff}
    />
  );
}
