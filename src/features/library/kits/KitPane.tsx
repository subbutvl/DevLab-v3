import { ArrowRight, Download, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AffectedList } from "@/components/common/AffectedList";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { entryProblem, type Kit, type KitDetails } from "@/core/kits/kit";
import type { LibraryItem } from "@/core/library/item";
import { trashKit } from "@/lib/ipc/kits";
import { TRASH_NAME } from "@/lib/utils/platform";
import { toastError } from "@/lib/utils/toast";
import { useRefreshLibrary } from "../useLibrary";
import { KitDialog } from "./KitDialog";
import { missingProblem } from "./missingProblem";

export interface KitPaneProps {
  /** Give each kit its own `key`. */
  kit: Kit;
  items: readonly LibraryItem[];
  onApply: (details: KitDetails) => void;
}

/** One kit: its files and where they go. */
export function KitPane({ kit, items, onApply }: KitPaneProps) {
  const refresh = useRefreshLibrary();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { details } = kit;

  return (
    <section aria-label="Kit" className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-1.5 border-b px-3 py-2">
        <div className="flex items-center gap-2">
          <h2 className="min-w-0 flex-1 truncate text-body font-medium" title={kit.name}>
            {kit.name}
          </h2>
          <Button
            size="sm"
            disabled={!details || details.items.length === 0}
            onClick={() => {
              if (details) onApply(details);
            }}
          >
            <Download aria-hidden />
            Apply to a project…
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!details || kit.version === null}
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
            aria-label={`Delete ${kit.name}`}
            onClick={() => {
              setDeleting(true);
            }}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
        {details?.description ? (
          <p className="text-small wrap-anywhere">{details.description}</p>
        ) : null}
        {details === null ? (
          <p role="alert" className="text-small text-amber-800 dark:text-amber-400">
            kits/{kit.slug}.json can&apos;t be read or isn&apos;t valid. You can fix it in an
            editor.
          </p>
        ) : null}
      </div>
      <ul aria-label="Files in this kit" className="min-h-0 flex-1 overflow-y-auto">
        {details?.items.map((entry, index) => {
          const problem =
            missingProblem(entry, items) ?? entryProblem(entry, details.items.slice(0, index));
          return (
            <li key={index} className="border-b px-3 py-1.5 text-small">
              <p className="flex min-w-0 items-center gap-1.5 font-mono">
                <span className="truncate" title={`${entry.itemId}/${entry.file}`}>
                  {entry.itemId}/{entry.file}
                </span>
                <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-label="to" />
                <span className="truncate" title={entry.targetPath}>
                  {entry.targetPath}
                </span>
              </p>
              {problem ? (
                <p className="text-caption text-amber-800 dark:text-amber-400">{problem}</p>
              ) : null}
            </li>
          );
        })}
      </ul>

      {editing ? (
        <KitDialog
          kit={kit}
          items={items}
          onSaved={() => undefined}
          onClose={() => {
            setEditing(false);
          }}
        />
      ) : null}
      {deleting ? (
        <ConfirmDialog
          title={`Delete “${kit.name}”?`}
          confirmLabel={`Move to ${TRASH_NAME}`}
          onConfirm={() => {
            trashKit(kit.slug)
              .then(() => toast.success(`Moved ${kit.name} to the ${TRASH_NAME}`))
              .catch((error: unknown) => {
                toastError("Couldn't delete the kit", error);
              })
              .finally(() => void refresh());
          }}
          onClose={() => {
            setDeleting(false);
          }}
        >
          <p>
            You can restore it from there. Its items stay in the library, and projects don&apos;t
            change.
          </p>
          <AffectedList label="What is deleted" names={[`kits/${kit.slug}.json`]} />
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
