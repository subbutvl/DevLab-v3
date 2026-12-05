import { CopyButton } from "@/components/common/CopyButton";
import { WebLink } from "@/components/common/WebLink";
import { remoteWebUrl } from "@/core/links";
import type { GitSummary, Project } from "@/core/types";
import { useDates } from "@/features/preferences";
import { formatDateTime, pluralize } from "@/lib/utils/format";
import { Fact, Panel } from "@/components/common/Panel";

export interface GitPanelProps {
  project: Project;
}

export function GitPanel({ project }: GitPanelProps) {
  const { git, gitError, hasGit } = project;
  let content;
  if (gitError !== null) {
    content = (
      <p className="text-small break-words text-amber-700 dark:text-amber-400">
        Git couldn't read this repository: {gitError}
      </p>
    );
  } else if (git === null) {
    content = (
      <p className="text-small text-muted-foreground">
        {hasGit ? "Not checked yet." : "This project isn't a git repository."}
      </p>
    );
  } else {
    content = <GitFacts git={git} />;
  }
  return <Panel title="Git">{content}</Panel>;
}

function describeChanges({ dirtyCount, untrackedCount }: GitSummary): string {
  const parts = [
    dirtyCount > 0 ? pluralize(dirtyCount, "changed file") : null,
    untrackedCount > 0 ? pluralize(untrackedCount, "new item") : null,
  ].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(", ") : "None";
}

function describeSync({ ahead, behind }: GitSummary): string {
  const parts = [
    ahead > 0 ? `${String(ahead)} to push` : null,
    behind > 0 ? `${String(behind)} to pull` : null,
  ].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(", ") : "Nothing to push or pull";
}

function GitFacts({ git }: { git: GitSummary }) {
  const formatDate = useDates();
  const { branch, remoteUrl } = git;
  const webUrl = remoteUrl === null ? null : remoteWebUrl(remoteUrl);

  return (
    <dl>
      <Fact label="Branch">
        {branch === null ? (
          "Not on a branch"
        ) : (
          <>
            <span className="truncate font-mono" title={branch}>
              {branch}
            </span>
            <CopyButton label="Copy branch" text={branch} />
          </>
        )}
      </Fact>
      <Fact label="Remote">
        {remoteUrl === null ? (
          <span className="text-rose-700 dark:text-rose-400">No remote called "origin"</span>
        ) : (
          <>
            <span className="truncate font-mono" title={remoteUrl}>
              {webUrl ? <WebLink url={webUrl}>{remoteUrl}</WebLink> : remoteUrl}
            </span>
            <CopyButton label="Copy remote URL" text={remoteUrl} />
          </>
        )}
      </Fact>
      <Fact label="Changes">{describeChanges(git)}</Fact>
      {remoteUrl === null ? null : (
        <Fact label="Sync">
          <span title="As of the last fetch">{describeSync(git)}</span>
        </Fact>
      )}
      <Fact label="Last commit">
        {git.lastCommitAt === null ? (
          "No commits yet"
        ) : (
          <>
            <span className="truncate" title={git.lastCommitMessage ?? undefined}>
              {git.lastCommitMessage || "(no message)"}
            </span>
            <span
              className="shrink-0 text-muted-foreground"
              title={formatDateTime(git.lastCommitAt)}
            >
              · {formatDate(git.lastCommitAt)}
            </span>
          </>
        )}
      </Fact>
    </dl>
  );
}
