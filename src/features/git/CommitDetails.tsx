import { useState, type ReactNode } from "react";
import { CopyButton } from "@/components/common/CopyButton";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Button } from "@/components/ui/button";
import { shortHash, type CommitFile, type CommitInfo, type Label } from "@/core/git/history";
import { cn } from "@/lib/utils";
import { formatDateTime, pluralize } from "@/lib/utils/format";
import { KINDS } from "./changeLabels";
import { CommitLabel } from "./CommitLabel";
import { DiffView } from "./DiffView";
import { useCommit, useCommitDiff } from "./useHistory";

export interface CommitDetailsProps {
  projectPath: string;
  hash: string;
  labels: readonly Label[] | undefined;
  /** Shows another commit. */
  onSelect: (hash: string) => void;
  handOff: ReactNode;
}

/** A commit's message and files, and the diff of one. Give each commit its own `key`. */
export function CommitDetails({
  projectPath,
  hash,
  labels = [],
  onSelect,
  handOff,
}: CommitDetailsProps) {
  const query = useCommit(projectPath, hash);
  const [chosen, setChosen] = useState<CommitFile | null>(null);
  const info = query.data;
  const file = chosen ?? info?.files[0] ?? null;
  const diff = useCommitDiff(projectPath, hash, file);

  if (query.isError) {
    return (
      <div className="p-4">
        <ErrorPanel
          title="Couldn't read the commit"
          error={query.error}
          onRetry={() => void query.refetch()}
        />
        {handOff}
      </div>
    );
  }
  if (!info) {
    return (
      <div role="status" aria-label="Loading the commit" className="p-4">
        <div className="h-24 animate-pulse rounded-lg bg-muted" />
      </div>
    );
  }
  return (
    <section aria-label="Commit" className="flex min-h-0 flex-1 flex-col">
      <Summary info={info} labels={labels} onSelect={onSelect} />
      <div className="max-h-1/4 shrink-0 overflow-auto border-b">
        <ul aria-label="Changed files">
          {info.files.map((item) => (
            <li key={item.path}>
              <FileButton
                file={item}
                open={item === file}
                onClick={() => {
                  setChosen(item);
                }}
              />
            </li>
          ))}
        </ul>
        {info.totalFiles > info.files.length ? (
          <p className="px-3 py-1 text-caption text-muted-foreground">
            Only the first {info.files.length} of {info.totalFiles} files are listed.
          </p>
        ) : null}
        {info.totalFiles === 0 ? (
          <p className="px-3 py-2 text-small text-muted-foreground">
            {info.parents.length > 1
              ? "Nothing changed compared with the first parent."
              : "This commit changes no files."}
          </p>
        ) : null}
      </div>
      {file ? (
        <DiffView
          path={file.path}
          original={file.original}
          note={pluralize(info.totalFiles, "file")}
          id={file.path}
          query={diff}
          blocked={null}
          handOff={handOff}
        />
      ) : null}
    </section>
  );
}

interface SummaryProps {
  info: CommitInfo;
  labels: readonly Label[];
  onSelect: (hash: string) => void;
}

function Summary({ info, labels, onSelect }: SummaryProps) {
  const [subject = "", ...rest] = info.message.split("\n");
  const body = rest.join("\n").trim();
  return (
    <div
      className="flex max-h-1/3 shrink-0 flex-col gap-1.5 overflow-auto border-b p-3 outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
      // Focusable, so a long message also scrolls with the keyboard.
      tabIndex={0}
      role="region"
      aria-label="Message"
    >
      <h2 className="text-body font-medium wrap-anywhere">
        {subject === "" ? "(no message)" : subject}
      </h2>
      {body ? (
        <p className="font-mono text-small wrap-anywhere whitespace-pre-wrap">{body}</p>
      ) : null}
      {labels.length > 0 ? (
        <ul aria-label="Branches and tags" className="flex flex-wrap gap-1">
          {labels.map((label) => (
            <li key={`${label.kind}-${label.name}`} className="flex max-w-full">
              <CommitLabel label={label} />
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-caption wrap-anywhere text-muted-foreground">
        {info.author}, {formatDateTime(info.authorDate)}
      </p>
      {info.committer !== info.author ? (
        <p className="text-caption wrap-anywhere text-muted-foreground">
          Committed by {info.committer}, {formatDateTime(info.commitDate)}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
        <span className="flex items-center font-mono">
          {shortHash(info.hash)}
          <CopyButton label="Copy the full hash" text={info.hash} />
        </span>
        {info.parents.length > 0 ? (
          <span className="flex flex-wrap items-center gap-1">
            {info.parents.length === 1 ? "Parent" : "Parents"}
            {info.parents.map((parent) => (
              <Button
                key={parent}
                variant="link"
                size="xs"
                className="h-auto px-0.5 font-mono"
                aria-label={`Show the parent ${shortHash(parent)}`}
                onClick={() => {
                  onSelect(parent);
                }}
              >
                {shortHash(parent)}
              </Button>
            ))}
          </span>
        ) : null}
      </div>
    </div>
  );
}

interface FileButtonProps {
  file: CommitFile;
  open: boolean;
  onClick: () => void;
}

function FileButton({ file, open, onClick }: FileButtonProps) {
  const kind = KINDS[file.kind];
  return (
    <button
      type="button"
      aria-current={open}
      title={file.original ? `${file.original} → ${file.path}` : file.path}
      className={cn(
        "flex h-7 w-full items-center gap-2 px-3 text-left text-small outline-none [content-visibility:auto] hover:bg-muted/60 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset",
        open && "bg-muted",
      )}
      onClick={onClick}
    >
      <span
        role="img"
        aria-label={kind.name}
        className={cn("w-3 shrink-0 text-center font-mono", kind.className)}
      >
        {kind.letter}
      </span>
      <span className={cn("truncate font-mono", file.kind === "deleted" && "line-through")}>
        {file.path}
      </span>
    </button>
  );
}
