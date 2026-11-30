import { useRef, useState } from "react";
import { toast } from "sonner";
import { formatDetails, itemPath, withFields, type LibraryItem } from "@/core/library/item";
import { basename } from "@/core/paths";
import { saveLibraryFile } from "@/lib/ipc/library";
import { ItemDialog, type ItemDraft } from "./ItemDialog";
import { useRefreshLibrary } from "./useLibrary";

export interface EditItemProps {
  item: LibraryItem;
  /** Relative to the item. */
  file: string;
  /** What was opened, and its version. */
  text: string;
  version: string;
  onClose: () => void;
}

/**
 * Edits an item's details and one of its files. A refresh doesn't change what is edited, and
 * saving fails if another program changed a file since it was opened.
 */
export function EditItem(props: EditItemProps) {
  const refresh = useRefreshLibrary();
  // As they were when the dialog was opened.
  const [{ item, file, text, version }] = useState(props);
  const { details } = item;
  /** What is on the disk now. If only the text could be saved, trying again goes on. */
  const disk = useRef({
    text,
    textVersion: version,
    details: details ? formatDetails(details) : null,
    detailsVersion: item.version,
  });

  const toJson = ({ fields }: ItemDraft): string | null =>
    details ? formatDetails(withFields(details, fields)) : null;

  return (
    <ItemDialog
      title={`Edit “${item.name}”`}
      description={`This changes the item in the library, but not the projects. Its folder keeps the name ${item.slug}.`}
      confirmLabel="Save"
      fileName={basename(file)}
      initial={{
        type: item.type,
        fields: {
          name: details?.name ?? item.name,
          description: details?.description ?? "",
          tags: details?.tags.join(", ") ?? "",
        },
        text,
      }}
      canChooseType={false}
      hasDetails={details !== null}
      toJson={toJson}
      onSave={async (content) => {
        const saved = disk.current;
        try {
          if (content.text !== saved.text) {
            const result = await saveLibraryFile(
              itemPath(item, file),
              content.text,
              saved.textVersion,
            );
            saved.text = content.text;
            saved.textVersion = result.version;
          }
          const { json } = content;
          if (json !== null && json !== saved.details && saved.detailsVersion !== null) {
            const path = itemPath(item, "item.json");
            const result = await saveLibraryFile(path, json, saved.detailsVersion);
            saved.details = json;
            saved.detailsVersion = result.version;
          }
          toast.success(`Saved ${item.name}`);
        } finally {
          await refresh();
        }
      }}
      onClose={props.onClose}
    />
  );
}
