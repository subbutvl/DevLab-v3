import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { GitSummary } from "@/core/types";
import { makeGit } from "@/test/factories";
import { GitIndicator, type GitIndicatorProps } from "./GitIndicator";

function show(project: Partial<GitIndicatorProps["project"]>) {
  render(
    <TooltipProvider>
      <GitIndicator project={{ hasGit: true, git: null, gitError: null, ...project }} />
    </TooltipProvider>,
  );
  return screen.getByRole("img");
}

const showGit = (git: Partial<GitSummary>) => show({ git: makeGit(git) });

describe("GitIndicator", () => {
  it("shows the branch, changes and commits to push and pull", () => {
    const indicator = showGit({
      branch: "feature/login",
      dirtyCount: 1,
      untrackedCount: 2,
      ahead: 3,
      behind: 4,
      lastCommitMessage: "Add login",
    });
    expect(indicator).toHaveTextContent("feature/login↑3↓4");
    expect(indicator).toHaveAccessibleName(
      "Branch feature/login. 1 changed file, 2 new items. 3 commits to push. " +
        "4 commits to pull, as of the last fetch. https://example.com/app.git. " +
        "Last commit: Add login",
    );
  });

  it("says when there is no remote, no branch or no commits", () => {
    expect(showGit({ remoteUrl: null, branch: null, detached: true })).toHaveAccessibleName(
      'Not on a branch. No uncommitted changes. No remote called "origin". No commits yet',
    );
  });

  it.each([
    [{ gitError: "Git took too long." }, "Git error: Git took too long."],
    [{ hasGit: true }, "Not checked yet"],
    [{ hasGit: false }, "Not a repository"],
  ])("explains why there is no summary: %j", (project, name) => {
    expect(show(project)).toHaveAccessibleName(name);
  });
});
