import { useId, useState, type SyntheticEvent } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatKit, validateKit, withKitFields, type Kit, type KitFields } from "@/core/kits/kit";
import { slugify, type LibraryItem } from "@/core/library/item";
import { findSecrets } from "@/core/library/secrets";
import { saveKit } from "@/lib/ipc/kits";
import { SecretCheck } from "../SecretCheck";
import { useRefreshLibrary } from "../useLibrary";
import { useUnsavedWork } from "@/lib/hooks/useUnsavedWork";
import { KitFiles } from "./KitFiles";

export interface KitDialogProps {
  /** Null creates a new one. Only pass kits with valid details. */
  kit: Kit | null;
  items: readonly LibraryItem[];
  onSaved: (slug: string) => void;
  onClose: () => void;
}

/** Creates or edits a kit. It's checked for secrets, like everything in the library. */
export function KitDialog({ items, onSaved, onClose, ...props }: KitDialogProps) {
  const id = useId();
  const refresh = useRefreshLibrary();
  // As it was when the dialog was opened.
  const [kit] = useState(props.kit);
  const details = kit?.details ?? null;
  const [initial] = useState<KitFields>({
    name: details?.name ?? "",
    description: details?.description ?? "",
    items: details?.items ?? [],
  });
  const [fields, setFields] = useState(initial);
  const [confirmedJson, setConfirmedJson] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asksToDiscard, setAsksToDiscard] = useState(false);

  const problem = validateKit(fields);
  const json = formatKit(withKitFields(details, fields));
  // The fields themselves as well: in JSON, quotes and backslashes are escaped.
  const plain = [fields.name, fields.description, ...fields.items.map((item) => item.targetPath)];
  const inFields = findSecrets(plain.join("\n"));
  const findings = (inFields.length > 0 ? inFields : findSecrets(json)).map((finding) => ({
    ...finding,
    inDetails: true,
  }));
  const confirmed = confirmedJson === json;
  const canSave = problem === null && (findings.length === 0 || confirmed) && !busy;

  const dirty = JSON.stringify(fields) !== JSON.stringify(initial);
  const blocker = useUnsavedWork(dirty ? fields.name.trim() || "New kit" : null);

  const change = (next: Partial<KitFields>) => {
    setFields({ ...fields, ...next });
    setError(null);
  };
  const close = () => {
    if (busy) return;
    if (dirty) setAsksToDiscard(true);
    else onClose();
  };
  const save = async () => {
    const slug = kit?.slug ?? slugify(fields.name);
    await saveKit(slug, json, kit?.version ?? null);
    toast.success(`Saved ${fields.name.trim()}`);
    await refresh();
    onSaved(slug);
  };
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (!canSave) return;
    setBusy(true);
    setError(null);
    save().then(onClose, (reason: unknown) => {
      setBusy(false);
      setError(reason instanceof Error ? reason.message : String(reason));
    });
  };

  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-190">
          <form onSubmit={submit} className="flex max-h-[calc(92vh-3rem)] min-w-0 flex-col gap-3">
            <DialogHeader>
              <DialogTitle className="text-title">
                {kit ? `Edit “${kit.name}”` : "New kit"}
              </DialogTitle>
              <DialogDescription className="text-small wrap-anywhere">
                {kit
                  ? `This changes the kit, but not the projects. Its file stays kits/${kit.slug}.json.`
                  : "Choose files from your library, and where they go in a project."}
              </DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
              <div className="flex min-w-0 flex-col gap-1">
                <label htmlFor={`${id}-name`} className="text-small font-medium">
                  Name
                </label>
                <Input
                  id={`${id}-name`}
                  value={fields.name}
                  autoComplete="off"
                  aria-describedby={`${id}-problem`}
                  onChange={(event) => {
                    change({ name: event.target.value });
                  }}
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <label htmlFor={`${id}-description`} className="text-small font-medium">
                  Description (optional)
                </label>
                <Input
                  id={`${id}-description`}
                  value={fields.description}
                  autoComplete="off"
                  onChange={(event) => {
                    change({ description: event.target.value });
                  }}
                />
              </div>
            </div>
            <KitFiles
              entries={fields.items}
              items={items}
              onChange={(next) => {
                change({ items: next });
              }}
            />
            <p id={`${id}-problem`} role="status" className="text-small text-destructive">
              {dirty ? problem : null}
            </p>
            <SecretCheck
              findings={findings}
              confirmed={confirmed}
              onConfirm={(checked) => {
                setConfirmedJson(checked ? json : null);
              }}
            />
            {error ? (
              <p role="alert" className="text-small wrap-anywhere text-destructive">
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={busy} onClick={close}>
                Cancel
              </Button>
              <Button type="submit" disabled={!canSave}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {asksToDiscard || blocker.status === "blocked" ? (
        <ConfirmDialog
          title="Discard your changes?"
          confirmLabel="Discard"
          onConfirm={() => {
            if (blocker.status === "blocked") blocker.proceed();
            onClose();
          }}
          onClose={() => {
            setAsksToDiscard(false);
            if (blocker.status === "blocked") blocker.reset();
          }}
        >
          <p>What you changed here isn&apos;t saved. It&apos;s lost if you discard it.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
