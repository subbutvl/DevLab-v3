import { KeyRound, Pencil, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AffectedList } from "@/components/common/AffectedList";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState } from "@/components/common/EmptyState";
import { SegmentedControl } from "@/components/common/SegmentedControl";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { mayContainKeys } from "@/core/context/patterns";
import { itemPath, libraryFileProblem, type LibraryItem } from "@/core/library/item";
import { trashItem } from "@/lib/ipc/library";
import { TRASH_NAME } from "@/lib/utils/platform";
import { toastError } from "@/lib/utils/toast";
import { EditItem } from "./EditItem";
import { ItemContents } from "./ItemContents";
import { ItemHistory } from "./ItemHistory";
import { ITEM_TYPE_INFO } from "./itemTypes";
import { useLibraryFile, useRefreshLibrary } from "./useLibrary";

type View = "content" | "history";

export interface ItemPaneProps {
  /** Give each item its own `key`. */
  item: LibraryItem;
}

/** One item: its content, its history, and editing or deleting it. */
export function ItemPane({ item }: ItemPaneProps) {
  const refresh = useRefreshLibrary();
  const [view, setView] = useState<View>("content");
  const [wantedFile, setWantedFile] = useState<string | null>(null);
  const [shown, setShown] = useState(!mayContainKeys(item.type));
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const file = item.files.find(({ path }) => path === wantedFile) ?? item.files[0];
  const path = file ? itemPath(item, file.path) : null;
  const opened = useLibraryFile(shown ? path : null);
  const content = opened.data?.content;

  let editProblem: string | null;
  if (!file) editProblem = "This item has no files";
  else if (!shown) editProblem = "Show the file first";
  else if (content?.kind !== "text") editProblem = "Only text files can be edited";
  else if (content.locked === "mixedLineEndings" || content.locked === "readOnly") {
    editProblem =
      content.locked === "readOnly" ? "This file is read-only" : "It mixes line endings";
  } else editProblem = libraryFileProblem(file.path);

  let body: ReactNode;
  if (!file || path === null) {
    body = (
      <EmptyState icon={KeyRound} title="No files" hint="This item has no files in its folder." />
    );
  } else if (!shown) {
    body = (
      <EmptyState
        icon={KeyRound}
        title="This file can contain keys"
        hint="MCP settings often contain passwords or keys. DevLab only reads the file and its history when you show it."
        action={
          <Button
            onClick={() => {
              setShown(true);
            }}
          >
            Show
          </Button>
        }
      />
    );
  } else if (view === "history") {
    body = <ItemHistory key={path} path={path} />;
  } else {
    body = (
      <div className="min-h-0 flex-1 overflow-auto">
        <ItemContents key={path} fileName={file.path} opened={opened} />
      </div>
    );
  }

  const { label } = ITEM_TYPE_INFO[item.type];
  return (
    <section aria-label="Item" className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-1.5 border-b px-3 py-2">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-body font-medium" title={item.name}>
              {item.name}
            </h2>
            <p className="truncate text-caption text-muted-foreground">
              {[label, ...(item.details?.tags ?? [])].join(" · ")}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={editProblem !== null}
            title={editProblem ?? undefined}
            onClick={() => {
              setEditing(true);
            }}
          >
            <Pencil aria-hidden />
            Edit…
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            title="Delete…"
            aria-label={`Delete ${item.name}`}
            onClick={() => {
              setDeleting(true);
            }}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
        {item.details?.description ? (
          <p className="text-small wrap-anywhere">{item.details.description}</p>
        ) : null}
        {item.details === null ? (
          <p role="alert" className="text-small text-amber-800 dark:text-amber-400">
            The details in item.json are missing or not valid. You can fix them in an editor.
          </p>
        ) : null}
        <div className="flex items-center gap-2">
          <SegmentedControl<View>
            label="Show"
            options={[
              { value: "content", label: "Content" },
              { value: "history", label: "History" },
            ]}
            value={view}
            onChange={setView}
          />
          {item.files.length > 1 && file ? (
            <Select value={file.path} onValueChange={setWantedFile}>
              <SelectTrigger size="sm" aria-label="File" className="max-w-72 min-w-0 font-mono">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {item.files.map((entry) => (
                  <SelectItem key={entry.path} value={entry.path}>
                    {entry.path}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <span className="truncate font-mono text-caption text-muted-foreground">
              {file?.path}
            </span>
          )}
        </div>
      </div>
      {body}

      {editing && file && content?.kind === "text" ? (
        <EditItem
          item={item}
          file={file.path}
          text={content.text}
          version={content.version}
          onClose={() => {
            setEditing(false);
          }}
        />
      ) : null}
      {deleting ? (
        <ConfirmDialog
          title={`Delete “${item.name}”?`}
          confirmLabel={`Move to ${TRASH_NAME}`}
          onConfirm={() => {
            trashItem(item.type, item.slug)
              .then(() => toast.success(`Moved ${item.name} to the ${TRASH_NAME}`))
              .catch((error: unknown) => {
                toastError("Couldn't delete the item", error);
              })
              .finally(() => void refresh());
          }}
          onClose={() => {
            setDeleting(false);
          }}
        >
          <p>You can restore it from there. Projects don't change.</p>
          <AffectedList
            label="What is deleted"
            names={[`items/${item.id}/`, ...item.files.map((entry) => entry.path)]}
          />
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
