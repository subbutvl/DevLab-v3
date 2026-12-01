import { useId, useState, type ReactNode, type SyntheticEvent } from "react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ITEM_TYPES, type ItemType } from "@/core/context/patterns";
import { validateFields, type ItemFields } from "@/core/library/item";
import { findSecrets } from "@/core/library/secrets";
import { TextFile } from "@/features/files";
import { ITEM_TYPE_INFO } from "./itemTypes";
import { SecretCheck, type FoundSecret } from "./SecretCheck";
import { useUnsavedWork } from "@/lib/hooks/useUnsavedWork";

export interface ItemDraft {
  type: ItemType;
  fields: ItemFields;
  text: string;
}

/** Exactly what is checked and then saved. */
export interface ItemContent {
  draft: ItemDraft;
  /** The content of `item.json`, or null if it stays as it is. */
  json: string | null;
  text: string;
}

export interface ItemDialogProps {
  title: string;
  description: string;
  confirmLabel: string;
  fileName: string;
  initial: ItemDraft;
  /** The type decides the folder, so it can only be chosen for new items. */
  canChooseType: boolean;
  /** False if the item's details aren't valid, so only its text can be changed. */
  hasDetails: boolean;
  /** Turns the fields into `item.json`. Only called with valid fields. */
  toJson: (draft: ItemDraft) => string | null;
  /** Its error is shown in the dialog. */
  onSave: (content: ItemContent) => Promise<void>;
  onClose: () => void;
}

/** The exact content, as one text: a confirmation only counts for this. */
const keyOf = ({ json, text }: ItemContent) => JSON.stringify([json, text]);

function checkContent({ draft, json, text }: ItemContent): FoundSecret[] {
  // The fields themselves as well: in JSON, quotes and backslashes are escaped.
  const { name, description, tags } = draft.fields;
  const details = findSecrets([name, description, tags].join("\n"));
  const inJson = details.length > 0 || json === null ? [] : findSecrets(json);
  return [
    ...findSecrets(text).map((finding) => ({ ...finding, inDetails: false })),
    ...[...details, ...inJson].map((finding) => ({ ...finding, inDetails: true })),
  ];
}

/** Adds or edits an item, after the secret check. Mount it to open it. */
export function ItemDialog(props: ItemDialogProps) {
  const { title, description, confirmLabel, fileName, initial, onSave, onClose } = props;
  const { canChooseType, hasDetails, toJson } = props;
  const id = useId();
  const [draft, setDraft] = useState(initial);
  const [confirmedKey, setConfirmedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asksToDiscard, setAsksToDiscard] = useState(false);

  const problem = hasDetails ? validateFields(draft.fields) : null;
  const content: ItemContent = {
    draft,
    json: problem === null ? toJson(draft) : null,
    text: draft.text,
  };
  const findings = checkContent(content);
  const confirmed = confirmedKey === keyOf(content);
  const canSave = problem === null && (findings.length === 0 || confirmed) && !busy;

  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const blocker = useUnsavedWork(dirty ? draft.fields.name.trim() || fileName : null);

  const change = (next: Partial<ItemDraft>) => {
    setDraft({ ...draft, ...next });
    setError(null);
  };
  const changeField = (next: Partial<ItemFields>) => {
    change({ fields: { ...draft.fields, ...next } });
  };
  const close = () => {
    if (busy) return;
    if (dirty) setAsksToDiscard(true);
    else onClose();
  };
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (!canSave) return;
    setBusy(true);
    setError(null);
    onSave(content).then(onClose, (reason: unknown) => {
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
              <DialogTitle className="text-title">{title}</DialogTitle>
              <DialogDescription className="text-small wrap-anywhere">
                {description}
              </DialogDescription>
            </DialogHeader>

            {hasDetails ? (
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
                <Field label="Name" id={`${id}-name`}>
                  <Input
                    id={`${id}-name`}
                    value={draft.fields.name}
                    autoComplete="off"
                    aria-invalid={problem !== null}
                    aria-describedby={`${id}-problem`}
                    onChange={(event) => {
                      changeField({ name: event.target.value });
                    }}
                  />
                </Field>
                <Field label="Type" id={`${id}-type`}>
                  <Select
                    value={draft.type}
                    disabled={!canChooseType}
                    onValueChange={(value) => {
                      const type = ITEM_TYPES.find((item) => item === value);
                      if (type) change({ type });
                    }}
                  >
                    <SelectTrigger id={`${id}-type`} size="sm" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ITEM_TYPES.map((type) => (
                        <SelectItem key={type} value={type}>
                          {ITEM_TYPE_INFO[type].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Description (optional)" id={`${id}-description`}>
                  <Input
                    id={`${id}-description`}
                    value={draft.fields.description}
                    autoComplete="off"
                    onChange={(event) => {
                      changeField({ description: event.target.value });
                    }}
                  />
                </Field>
                <Field label="Tags (optional, with commas)" id={`${id}-tags`}>
                  <Input
                    id={`${id}-tags`}
                    value={draft.fields.tags}
                    autoComplete="off"
                    onChange={(event) => {
                      changeField({ tags: event.target.value });
                    }}
                  />
                </Field>
              </div>
            ) : null}
            <p id={`${id}-problem`} role="status" className="text-small text-destructive">
              {problem}
            </p>

            {/* Shrinks in a small window, so that the buttons can always be seen. */}
            <div className="min-h-24 shrink basis-[34vh] overflow-auto rounded-md border">
              <TextFile
                file={fileName}
                text={draft.text}
                view="source"
                onChange={(text) => {
                  change({ text });
                }}
                onOpenFile={() => undefined} // only rendered Markdown has links
              />
            </div>

            <SecretCheck
              findings={findings}
              confirmed={confirmed}
              onConfirm={(checked) => {
                setConfirmedKey(checked ? keyOf(content) : null);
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
                {confirmLabel}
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
          <p>What you changed here isn't saved. It's lost if you discard it.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-small font-medium">
        {label}
      </label>
      {children}
    </div>
  );
}
