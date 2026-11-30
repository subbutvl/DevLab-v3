import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createQueryClient } from "@/app/queryClient";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ProjectDraft } from "@/core/types";
import type { ImportItem } from "@/db/projects";
import type { ScanRootWithCount } from "@/db/scanRoots";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { ReviewTable } from "./ReviewTable";

const draft = (name: string): ProjectDraft => ({
  rootId: "r1",
  path: `C:\\code\\${name}`,
  name,
  description: `${name} description`,
  stacks: [],
  primaryStack: null,
  hasGit: false,
  dirModifiedAt: null,
  artifacts: [],
  detectionErrors: [],
  activity: null,
});

const roots: ScanRootWithCount[] = [
  { id: "r1", path: "C:\\code", maxDepth: 4, lastScannedAt: null, addedAt: "", projectCount: 0 },
];

const workspaces: WorkspaceWithCount[] = [
  { id: "w-work", name: "Work", color: "blue", sortOrder: 0, createdAt: "", projectCount: 0 },
  {
    id: "w-personal",
    name: "Personal",
    color: "slate",
    sortOrder: 1,
    createdAt: "",
    projectCount: 0,
  },
];

function setup() {
  const onImport = vi.fn<(items: ImportItem[]) => void>();
  render(
    <QueryClientProvider client={createQueryClient()}>
      <TooltipProvider>
        <ReviewTable
          drafts={[draft("alpha"), draft("beta")]}
          roots={roots}
          workspaces={workspaces}
          defaultWorkspaceId={null}
          importing={false}
          onImport={onImport}
          onCancel={vi.fn()}
        />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  /** [name, workspaceId] of the last import call. */
  const imported = () =>
    onImport.mock.lastCall?.[0].map((item) => [item.draft.name, item.workspaceId]);
  return { imported, user: userEvent.setup() };
}

describe("ReviewTable", () => {
  it("selects everything by default and imports into Personal", async () => {
    const { imported, user } = setup();

    expect(screen.getByText("alpha description")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Import 2 projects" }));

    expect(imported()).toEqual([
      ["alpha", "w-personal"],
      ["beta", "w-personal"],
    ]);
  });

  it("imports only the checked rows and disables import when none are checked", async () => {
    const { imported, user } = setup();

    await user.click(screen.getByRole("checkbox", { name: "Import alpha" }));
    await user.click(screen.getByRole("button", { name: "Import 1 project" }));
    expect(imported()).toEqual([["beta", "w-personal"]]);

    await user.click(screen.getByRole("checkbox", { name: "Select all" }));
    await user.click(screen.getByRole("checkbox", { name: "Deselect all" }));
    expect(screen.getByRole("button", { name: "Import 0 projects" })).toBeDisabled();
  });

  it("shows paths relative to their scan root", () => {
    setup();
    // Name and path cells both read "alpha": the path is relative to C:\code.
    expect(screen.getAllByText("alpha")).toHaveLength(2);
    expect(screen.queryByText("C:\\code\\alpha")).not.toBeInTheDocument();
  });
});
