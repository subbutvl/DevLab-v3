import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "@/app/queryClient";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DEFAULT_ACTIVITY_SETTINGS } from "@/core/activity/status";
import { ALL_PROJECTS, DEFAULT_PROJECT_VIEW, type ProjectView } from "@/core/projects/view";
import type { WorkspaceWithCount } from "@/db/workspaces";
import type * as Router from "@tanstack/react-router";
import { useDashboardStore } from "@/lib/stores/dashboard";
import { makeGit, makeProject, makeStack } from "@/test/factories";
import { ProjectsDashboard } from "./ProjectsDashboard";

const navigate = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof Router>()),
  useNavigate: () => navigate,
}));

const workspace = (id: string, name: string): WorkspaceWithCount => ({
  id,
  name,
  color: "blue",
  sortOrder: 0,
  createdAt: "",
  projectCount: 0,
});

const projects = [
  makeProject("alpha", { lastActivityAt: "2026-03-03T00:00:00.000Z" }),
  makeProject("beta", {
    missing: true,
    lastActivityAt: "2026-02-02T00:00:00.000Z",
    stacks: [makeStack({ stack: "dotnet", framework: "ASP.NET Core" })],
  }),
  makeProject("gamma", {
    rootId: null,
    git: makeGit({ untrackedCount: 1 }),
    lastActivityAt: "2026-01-01T00:00:00.000Z",
  }),
];

function Harness({ scope, gitInstalled }: { scope: string; gitInstalled: boolean }) {
  const [view, setView] = useState<ProjectView>(DEFAULT_PROJECT_VIEW);
  return (
    <ProjectsDashboard
      scope={scope}
      projects={projects}
      workspaces={[workspace("w1", "Work"), workspace("w2", "Home")]}
      roots={[]}
      view={view}
      thresholds={DEFAULT_ACTIVITY_SETTINGS.thresholds}
      gitInstalled={gitInstalled}
      onViewChange={(changes) => {
        setView((current) => ({ ...current, ...changes }));
      }}
    />
  );
}

function setup(scope = ALL_PROJECTS, gitInstalled = true) {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <TooltipProvider>
        <Harness scope={scope} gitInstalled={gitInstalled} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

/** Names in row order, without the header. */
const rowNames = () =>
  screen
    .getAllByRole("checkbox", { name: /^Select (?!all)/ })
    .map((box) => box.getAttribute("aria-label")?.replace("Select ", ""));

const row = (name: string) => screen.getByRole("row", { name: new RegExp(name) });

describe("ProjectsDashboard", () => {
  beforeEach(() => {
    navigate.mockReset();
    useDashboardStore.getState().setReturnTo(null);
    // jsdom has no layout; the virtualizer needs a height to show any rows.
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sorts newest first, and by a column when its header is clicked", async () => {
    const user = setup();
    expect(rowNames()).toEqual(["alpha", "beta", "gamma"]);

    await user.click(screen.getByRole("button", { name: "Activity" }));
    expect(rowNames()).toEqual(["gamma", "beta", "alpha"]);
    expect(screen.getByRole("columnheader", { name: "Activity" })).toHaveAttribute(
      "aria-sort",
      "ascending",
    );
  });

  it("shows the workspace column only in All projects", () => {
    setup("w1");
    expect(screen.queryByRole("columnheader", { name: "Workspace" })).not.toBeInTheDocument();
  });

  it("filters by uncommitted changes, unless git is missing", async () => {
    const user = setup();
    await user.click(screen.getByRole("button", { name: "Uncommitted" }));
    expect(rowNames()).toEqual(["gamma"]);
  });

  it("hides the git column and filter without git", () => {
    setup(ALL_PROJECTS, false);
    expect(screen.queryByRole("columnheader", { name: "Git" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Uncommitted" })).not.toBeInTheDocument();
  });

  it("can't refresh a project whose scan root was removed", async () => {
    const user = setup();
    await user.click(screen.getByRole("button", { name: "Actions for gamma" }));
    expect(screen.getByRole("menuitem", { name: "Refresh (scan root removed)" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("can't open a project whose folder isn't available", () => {
    setup();
    const reveal = (name: string) =>
      screen.getByRole("button", { name: new RegExp("^Show in .*: " + name + "$") });
    expect(reveal("alpha")).toBeEnabled();
    expect(reveal("beta")).toBeDisabled();
    expect(reveal("beta")).toHaveAttribute(
      "title",
      "Its folder is missing. Refresh to check again",
    );
    expect(reveal("gamma")).toBeDisabled();
    expect(reveal("gamma")).toHaveAttribute("title", "Its scan root was removed");
  });

  it("filters by stack, then resets", async () => {
    const user = setup();
    await user.click(screen.getByRole("button", { name: "Stack" }));
    await user.click(screen.getByRole("menuitemcheckbox", { name: /^\.NET/ }));
    await user.keyboard("{Escape}");
    expect(rowNames()).toEqual(["beta"]);

    await user.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(rowNames()).toHaveLength(3);
  });

  it("focuses the search with / and clears a search that matches nothing", async () => {
    const user = setup();
    await user.keyboard("/");
    const search = screen.getByRole("searchbox");
    expect(search).toHaveFocus();

    await user.type(search, "zzz");
    expect(await screen.findByText("No matching projects")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(search).toHaveValue("");
    expect(rowNames()).toHaveLength(3);
  });

  it("moves with the arrow keys, selects with Space and clears with Escape", async () => {
    const user = setup();
    row("alpha").focus();
    await user.keyboard("{ArrowDown}");
    expect(row("beta")).toHaveFocus();
    expect(row("alpha")).toHaveAttribute("tabindex", "-1");

    await user.keyboard(" {End} ");
    expect(row("gamma")).toHaveFocus();
    expect(row("beta")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("2 projects selected")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByText(/selected$/)).not.toBeInTheDocument();
  });

  it("opens the details with a click or Enter, but not from a button in the row", async () => {
    const user = setup();
    const details = (projectId: string) => [{ to: "/projects/$projectId", params: { projectId } }];
    await user.click(screen.getByRole("button", { name: "Actions for beta" }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("checkbox", { name: "Select beta" }));
    expect(navigate).not.toHaveBeenCalled();

    await user.click(screen.getByText("beta"));
    row("gamma").focus();
    await user.keyboard("{Enter}");
    expect(navigate.mock.calls).toEqual([details("beta"), details("gamma")]);
  });

  it("restores the search and focus when coming back from the details, once", () => {
    const place = { scope: ALL_PROJECTS, search: "a", projectId: "beta" };
    useDashboardStore.getState().setReturnTo(place);
    setup();
    expect(screen.getByRole("searchbox")).toHaveValue("a");
    expect(row("beta")).toHaveFocus();
    expect(useDashboardStore.getState().returnTo).toBeNull();
  });

  it("doesn't restore the place in another workspace", () => {
    useDashboardStore.getState().setReturnTo({ scope: "w2", search: "a", projectId: "beta" });
    setup();
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(document.body).toHaveFocus();
  });

  it("selects with Ctrl+click, without opening the details", async () => {
    const user = setup();
    await user.keyboard("{Control>}");
    await user.click(screen.getByText("alpha"));
    await user.keyboard("{/Control}");
    expect(row("alpha")).toHaveAttribute("aria-selected", "true");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("never acts on selected projects that a filter hides", async () => {
    const user = setup();
    await user.click(screen.getByRole("checkbox", { name: "Select all projects" }));
    expect(screen.getByText("3 projects selected")).toBeInTheDocument();

    await user.type(screen.getByRole("searchbox"), "beta");
    expect(await screen.findByText("1 project selected")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove from DevLab…" }));

    const dialog = screen.getByRole("alertdialog");
    const affected = within(dialog).getByRole("list", { name: "Projects to remove" });
    expect(
      within(affected)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["beta"]);
    expect(within(dialog).getByText(/Folders on disk are not touched/)).toBeInTheDocument();
  });

  it("applies a selected row's menu to the selection, and another row's menu to itself", async () => {
    const user = setup();
    await user.click(screen.getByRole("checkbox", { name: "Select alpha" }));
    await user.click(screen.getByRole("checkbox", { name: "Select beta" }));

    await user.click(screen.getByRole("button", { name: "Actions for alpha" }));
    expect(screen.getByRole("menuitem", { name: "Move 2 projects to…" })).toBeInTheDocument();
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("button", { name: "Actions for gamma" }));
    await user.click(screen.getByRole("menuitem", { name: "Move to…" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("gamma")).toBeInTheDocument();
    // "Work" already holds it, so "Home" is the target.
    expect(within(dialog).getByRole("combobox")).toHaveTextContent("Home");
  });
});
