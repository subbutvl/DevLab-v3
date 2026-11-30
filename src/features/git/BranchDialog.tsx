import { Check, Cloud, GitBranch, Plus, Search } from "lucide-react";
import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { branchLabel, searchBranches, type Branch, type RepoRefs } from "@/core/git/refs";
import { cn } from "@/lib/utils";
import { formatRelativeTime } from "@/lib/utils/format";

export type BranchChoice = { type: "switch"; branch: Branch } | { type: "create"; name: string };

export interface BranchDialogProps {
  refs: RepoRefs;
  /** Called after `onClose`. */
  onChoose: (choice: BranchChoice) => void;
  onClose: () => void;
}

/**
 * Finds a branch to switch to, or names a new one. Mount it to open it. Like the command
 * palette, the focus stays in the field and the arrow keys move through the list.
 */
export function BranchDialog({ refs, onChoose, onClose }: BranchDialogProps) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState(0);

  const found = searchBranches(refs, query);
  const choices: BranchChoice[] = found.branches.map((branch) => ({ type: "switch", branch }));
  if (found.create !== null) choices.push({ type: "create", name: found.create });
  const activeIndex = Math.min(position, choices.length - 1);
  const active = choices[activeIndex];
  const optionId = (index: number) => `${listId}-${String(index)}`;
  const activeId = active ? optionId(activeIndex) : undefined;
  const hidden = found.matches - found.branches.length;
  const unlisted = refs.total - refs.branches.length;

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  const choose = (choice: BranchChoice) => {
    onClose();
    if (choice.type === "create" || !choice.branch.current) onChoose(choice);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || !active) return;
    const { length } = choices;
    if (event.key === "ArrowDown") setPosition((activeIndex + 1) % length);
    else if (event.key === "ArrowUp") setPosition((activeIndex - 1 + length) % length);
    else if (event.key === "Enter") {
      if (!event.repeat) choose(active);
    } else return;
    event.preventDefault();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="top-[15%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-140"
      >
        <DialogTitle className="sr-only">Branches</DialogTitle>
        <DialogDescription className="sr-only">
          Switch to a branch, or type a new name to create one from the current commit.
        </DialogDescription>
        <div className="flex items-center gap-2 border-b px-3">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input
            type="text"
            role="combobox"
            aria-label="Find or create a branch"
            aria-expanded={choices.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            autoComplete="off"
            spellCheck={false}
            maxLength={200}
            placeholder="Find a branch, or name a new one"
            className="h-10 w-full bg-transparent text-body outline-none placeholder:text-muted-foreground"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPosition(0);
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        <div
          id={listId}
          role="listbox"
          aria-label="Branches"
          className="max-h-80 overflow-y-auto p-1"
        >
          {choices.map((choice, index) => (
            <div
              key={choice.type === "create" ? "create" : choice.branch.reference}
              id={optionId(index)}
              role="option"
              aria-selected={index === activeIndex}
              className={cn(
                "flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-small",
                index === activeIndex && "bg-muted",
              )}
              // Not "mouseenter": that also fires when the list scrolls under the pointer.
              onMouseMove={() => {
                if (index !== activeIndex) setPosition(index);
              }}
              onMouseDown={(event) => {
                event.preventDefault(); // keep the focus in the field
              }}
              onClick={() => {
                choose(choice);
              }}
            >
              <ChoiceContent choice={choice} />
            </div>
          ))}
        </div>
        {choices.length === 0 ? <Note>There are no branches yet. Type a name.</Note> : null}
        {hidden > 0 ? <Note>{hidden} more. Type more of the name to find them.</Note> : null}
        {unlisted > 0 ? <Note>{unlisted} older branches aren't listed.</Note> : null}
      </DialogContent>
    </Dialog>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="border-t px-3 py-2 text-caption text-muted-foreground">
      {children}
    </p>
  );
}

const iconClass = "size-4 shrink-0 text-muted-foreground";

function ChoiceContent({ choice }: { choice: BranchChoice }) {
  if (choice.type === "create") {
    return (
      <>
        <Plus className={iconClass} aria-hidden />
        <span className="truncate">
          Create <span className="font-mono">{choice.name}</span> from the current commit
        </span>
      </>
    );
  }
  const { branch } = choice;
  return (
    <>
      {branch.current ? (
        <Check role="img" aria-label="Current branch" className="size-4 shrink-0" />
      ) : branch.remote === null ? (
        <GitBranch className={iconClass} aria-hidden />
      ) : (
        <Cloud role="img" aria-label="Remote branch" className={iconClass} />
      )}
      <span className="max-w-72 shrink-0 truncate font-mono" title={branchLabel(branch)}>
        {branchLabel(branch)}
      </span>
      <span className="min-w-0 flex-1 truncate text-caption text-muted-foreground">
        {branch.subject}
      </span>
      <span className="shrink-0 text-caption text-muted-foreground">
        {formatRelativeTime(branch.date)}
      </span>
    </>
  );
}
