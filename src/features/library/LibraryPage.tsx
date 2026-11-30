import { BookOpen, RotateCcw, SearchX, TriangleAlert } from "lucide-react";
import { useId, useMemo, useState, type ReactNode } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { PageHeader } from "@/components/common/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { countTypes, filterContext, type ContextResult } from "@/core/context/find";
import { ITEM_TYPES } from "@/core/context/patterns";
import { pluralize } from "@/lib/utils/format";
import { ContextList } from "./ContextList";
import { ContextPreview } from "./ContextPreview";
import { ITEM_TYPE_INFO } from "./itemTypes";
import { useContextFiles } from "./queries";

const ALL_TYPES = "all";

/** Finds the AI context files of all projects (SPEC-phase-3.md §2). Read-only. */
export function LibraryPage() {
  const { files, failed, projectCount } = useContextFiles();
  const error = failed?.error ?? files.error;
  const found = files.data;

  let content: ReactNode;
  if (error) {
    content = (
      <ErrorPanel
        title="Couldn't look for AI context files"
        error={error}
        onRetry={() => void (failed ?? files).refetch()}
      />
    );
  } else if (!found) {
    content = (
      <div role="status" aria-label="Looking for AI context files" className="p-4">
        <div className="h-40 w-80 animate-pulse rounded-lg bg-muted" />
      </div>
    );
  } else if (found.files.length === 0) {
    content = (
      <>
        <Notices found={found} />
        <EmptyState
          icon={BookOpen}
          title="No AI context files found"
          hint={
            projectCount === 0
              ? "Import projects first. Then DevLab looks for files such as CLAUDE.md and AGENTS.md in them."
              : "DevLab looked for files such as CLAUDE.md, AGENTS.md and .cursor/rules in your projects."
          }
        />
      </>
    );
  } else {
    content = <FoundFiles found={found} />;
  }

  return (
    <>
      <PageHeader
        title="Library"
        meta={
          found
            ? `${pluralize(found.files.length, "AI context file")} in ${pluralize(projectCount, "project")}`
            : undefined
        }
        actions={
          <Button
            variant="outline"
            size="sm"
            // Stays focusable while it reads, so the keyboard focus isn't lost.
            aria-disabled={files.isFetching}
            onClick={() => {
              if (!files.isFetching) void files.refetch();
            }}
          >
            <RotateCcw aria-hidden />
            {files.isFetching ? "Looking…" : "Refresh"}
          </Button>
        }
      />
      {content}
    </>
  );
}

/** What is missing from the list, and why. */
function Notices({ found }: { found: ContextResult }) {
  const { incomplete, problems } = found;
  if (incomplete.length === 0 && problems.length === 0) return null;
  return (
    <div
      role="status"
      className="flex gap-2 border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-small"
    >
      <TriangleAlert className="size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
      <div className="flex max-h-24 min-w-0 flex-col gap-1 overflow-auto" tabIndex={0}>
        {incomplete.length > 0 ? (
          <p className="wrap-anywhere">
            There may be more files in {incomplete.join(", ")}: a limit was reached.
          </p>
        ) : null}
        {problems.map(({ project, message }, index) => (
          <p key={`${String(index)}-${project}`} className="wrap-anywhere">
            {project} couldn't be read: {message}
          </p>
        ))}
      </div>
    </div>
  );
}

function FoundFiles({ found }: { found: ContextResult }) {
  const typeLabel = useId();
  const [query, setQuery] = useState("");
  const [typeText, setTypeText] = useState<string>(ALL_TYPES);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const counts = useMemo(() => countTypes(found.files), [found.files]);
  const types = ITEM_TYPES.filter((type) => counts.has(type));
  // After a refresh, the chosen type may have no files left.
  const type = ITEM_TYPES.find((item) => item === typeText && counts.has(item)) ?? null;
  const visible = useMemo(
    () => filterContext(found.files, { query, type }),
    [found.files, query, type],
  );
  // Stays open while the filter hides it, and closes when the file is gone.
  const selected = found.files.find((file) => file.key === selectedKey);

  return (
    <>
      <Notices found={found} />
      <div className="flex min-h-0 flex-1">
        <div className="flex w-2/5 min-w-80 shrink-0 flex-col border-r">
          <div className="flex gap-2 border-b p-2">
            <Input
              type="search"
              aria-label="Search the files"
              placeholder="Search paths and projects"
              className="min-w-0 flex-1"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
            />
            <span id={typeLabel} className="sr-only">
              Type
            </span>
            <Select value={type ?? ALL_TYPES} onValueChange={setTypeText}>
              <SelectTrigger size="sm" aria-labelledby={typeLabel} className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_TYPES}>All types ({found.files.length})</SelectItem>
                {types.map((item) => (
                  <SelectItem key={item} value={item}>
                    {ITEM_TYPE_INFO[item].label} ({counts.get(item)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <p role="status" className="sr-only">
            {pluralize(visible.length, "file")} shown
          </p>
          {visible.length > 0 ? (
            <ContextList
              files={visible}
              selected={selected?.key ?? null}
              onSelect={setSelectedKey}
            />
          ) : (
            <EmptyState
              icon={SearchX}
              title="Nothing matches"
              hint="Change the search or the type."
            />
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          {selected ? (
            <ContextPreview key={selected.key} file={selected} />
          ) : (
            <EmptyState
              icon={BookOpen}
              title="No file selected"
              hint="Choose a file to see what it says."
            />
          )}
        </div>
      </div>
    </>
  );
}
