import type { MenuParts } from "@/components/common/menuParts";
import type { EntryRow } from "@/core/files/tree";
import { REVEAL_LABEL, TRASH_NAME } from "@/lib/utils/platform";
import type { FileActions } from "./useFileActions";

export interface FileMenuItemsProps {
  parts: MenuParts;
  /** Null is the project itself, which can't be renamed or deleted here. */
  row: EntryRow | null;
  actions: FileActions;
}

/** The same actions for the ⋯ menu and the right-click menu. */
export function FileMenuItems({ parts, row, actions }: FileMenuItemsProps) {
  const { Item, Separator } = parts;
  return (
    <>
      <Item
        onSelect={() => {
          actions.create("file", row);
        }}
      >
        New file…
      </Item>
      <Item
        onSelect={() => {
          actions.create("folder", row);
        }}
      >
        New folder…
      </Item>
      {row ? (
        <>
          <Separator />
          <Item
            disabled={row.kind === "link"}
            onSelect={() => {
              actions.reveal(row);
            }}
          >
            {REVEAL_LABEL}
          </Item>
          <Item
            disabled={row.kind === "link"}
            onSelect={() => {
              actions.rename(row);
            }}
          >
            Rename…
          </Item>
          <Separator />
          <Item
            variant="destructive"
            disabled={row.kind === "link"}
            onSelect={() => {
              actions.trash(row);
            }}
          >
            Move to {TRASH_NAME}…
          </Item>
        </>
      ) : null}
    </>
  );
}
