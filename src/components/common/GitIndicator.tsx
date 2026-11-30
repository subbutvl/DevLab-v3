import { CloudOff, TriangleAlert } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ProjectActivity } from "@/core/types";
import { pluralize } from "@/lib/utils/format";

export interface GitIndicatorProps {
  project: Pick<ProjectActivity, "hasGit" | "git" | "gitError">;
}

/** Branch, uncommitted changes, ahead/behind and "no remote" (DESIGN-SYSTEM.md §4). */
export function GitIndicator({ project }: GitIndicatorProps) {
  const { git, gitError, hasGit } = project;

  if (gitError !== null) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            role="img"
            aria-label={`Git error: ${gitError}`}
            className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400"
          >
            <TriangleAlert className="size-3.5" aria-hidden />
            Error
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-96 break-words">{gitError}</TooltipContent>
      </Tooltip>
    );
  }
  if (git === null) {
    const label = hasGit ? "Not checked yet" : "Not a repository";
    return (
      <span title={label} aria-label={label} role="img" className="text-muted-foreground">
        —
      </span>
    );
  }

  const branch = git.branch ?? "detached";
  const changes = git.dirtyCount + git.untrackedCount;
  const facts = [
    git.detached ? "Not on a branch" : `Branch ${branch}`,
    changes > 0
      ? `${pluralize(git.dirtyCount, "changed file")}, ${pluralize(git.untrackedCount, "new item")}`
      : "No uncommitted changes",
    git.ahead > 0 ? `${pluralize(git.ahead, "commit")} to push` : null,
    git.behind > 0 ? `${pluralize(git.behind, "commit")} to pull, as of the last fetch` : null,
    git.remoteUrl ?? 'No remote called "origin"',
    git.lastCommitMessage ? `Last commit: ${git.lastCommitMessage}` : "No commits yet",
  ].filter((fact) => fact !== null);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="img"
          aria-label={facts.join(". ")}
          className="inline-flex min-w-0 items-center gap-1.5"
        >
          <span className="truncate font-mono">{branch}</span>
          {changes > 0 ? (
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-amber-500" />
          ) : null}
          {git.ahead > 0 ? <span className="tabular-nums">↑{git.ahead}</span> : null}
          {git.behind > 0 ? <span className="tabular-nums">↓{git.behind}</span> : null}
          {git.remoteUrl === null ? (
            <CloudOff className="size-3.5 shrink-0 text-rose-700 dark:text-rose-400" aria-hidden />
          ) : null}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-96 break-words whitespace-pre-line">
        {facts.join("\n")}
      </TooltipContent>
    </Tooltip>
  );
}
