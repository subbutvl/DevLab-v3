import { GitBranch } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import type { Project } from "@/core/types";
import { useGitVersion } from "@/features/activity";
import { GitRepository, type GitRepositoryProps } from "./GitRepository";

export interface GitTabProps extends Omit<GitRepositoryProps, "project" | "checkCommit"> {
  project: Project;
  /** Why its folder can't be read, or null. */
  unavailable: string | null;
}

/** A project's git changes, remote, branches and history (SPEC-phase-2.md §4 to §6). */
export function GitTab({ unavailable, ...props }: GitTabProps) {
  const version = useGitVersion();
  if (unavailable !== null) {
    return <Unavailable title="Git not available" hint={`${unavailable}.`} />;
  }
  if (version.data === null) {
    return <Unavailable title="Git isn't installed" hint="Install git, then restart DevLab." />;
  }
  if (!props.project.hasGit) {
    return (
      <Unavailable
        title="Not a git repository"
        hint="If you set one up, choose Refresh in this project's menu."
      />
    );
  }
  return <GitRepository {...props} />;
}

function Unavailable({ title, hint }: { title: string; hint: string }) {
  return <EmptyState icon={GitBranch} title={title} hint={hint} />;
}
