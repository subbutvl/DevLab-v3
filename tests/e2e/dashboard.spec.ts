import { expect, test, type Page } from "@playwright/test";

// Mock backend: the first added folder holds "web-app" (node) and "api" (.NET); the second
// holds 1,000 projects. The database is in memory, so these tests never reload the page.

async function importFirstFolder(page: Page) {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  // The URL changes before the lazily loaded page is there.
  await expect(page.getByRole("grid", { name: "Projects" })).toBeVisible();
}

const workspaces = (page: Page) => page.getByRole("region", { name: "Workspaces" });

async function createWorkspace(page: Page, name: string) {
  await page.getByRole("button", { name: "New workspace" }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
}

test("filters, sorts and remembers the view of each workspace", async ({ page }) => {
  await importFirstFolder(page);
  const grid = page.getByRole("grid", { name: "Projects" });
  await expect(grid.getByRole("row")).toHaveCount(3);

  await page.getByRole("button", { name: "Stack", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: ".NET" }).click();
  await page.keyboard.press("Escape");
  await expect(grid.getByRole("row")).toHaveCount(2);
  await expect(grid.getByText("ASP.NET Core")).toBeVisible();

  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Path" }).click();
  await page.keyboard.press("Escape");
  await expect(grid.getByRole("columnheader", { name: "Path" })).toBeVisible();

  // Another workspace has its own view; going back restores this one.
  await workspaces(page).getByRole("button", { name: "Personal, 2 projects" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Personal" })).toBeVisible();
  await expect(grid.getByRole("row")).toHaveCount(3);
  await expect(grid.getByRole("columnheader", { name: "Path" })).toBeHidden();

  await workspaces(page).getByRole("button", { name: "All projects, 2 projects" }).click();
  await expect(grid.getByRole("row")).toHaveCount(2);
  await expect(grid.getByRole("columnheader", { name: "Path" })).toBeVisible();
});

test("manages workspaces without losing projects", async ({ page }) => {
  await importFirstFolder(page);
  const section = workspaces(page);

  await createWorkspace(page, "Work");
  await page.getByRole("button", { name: "New workspace" }).click();
  await page.getByLabel("Name", { exact: true }).fill("work");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByText('A workspace named "work" already exists.')).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  // Move both projects to Work.
  await page.getByRole("checkbox", { name: "Select all projects" }).click();
  await page
    .getByRole("toolbar", { name: "Selected projects" })
    .getByRole("button", { name: "Move to…" })
    .click();
  await expect(page.getByRole("list", { name: "Projects to move" })).toContainText("web-app");
  await page.getByRole("button", { name: "Move 2 projects" }).click();
  await expect(section.getByRole("button", { name: "Work, 2 projects" })).toBeVisible();

  // Reorder by dragging, then rename from the right-click menu.
  const items = section.getByRole("listitem");
  await expect(items.first()).toContainText("Personal");
  await items.nth(1).dragTo(items.first());
  await expect(items.first()).toContainText("Work");
  await items.first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename or change color…" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Clients");
  await page.getByTitle("pink").click();
  await page.getByRole("button", { name: "Save" }).click();
  const clients = section.getByRole("button", { name: "Clients, 2 projects" });
  await expect(clients).toBeVisible();

  // Deleting the active workspace moves its projects and goes back to All projects.
  await clients.click();
  await section.getByRole("button", { name: "Actions for Clients" }).click();
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await expect(page.getByRole("list", { name: "Projects that will move" })).toContainText("api");
  await page.getByRole("button", { name: "Move 2 projects and delete workspace" }).click();
  await expect(section.getByRole("button", { name: "Personal, 2 projects" })).toBeVisible();
  await expect(clients).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: "All projects" })).toBeVisible();
});

test("removes a project after confirming; Ctrl+R finds it again", async ({ page }) => {
  await importFirstFolder(page);
  const grid = page.getByRole("grid", { name: "Projects" });

  await page.keyboard.press("Control+r");
  await expect(page.getByText("Rescan finished")).toBeVisible();

  await grid.getByText("web-app").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Remove from DevLab…" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(grid.getByText("web-app")).toBeVisible();

  await page.getByRole("button", { name: "Actions for web-app" }).click();
  await page.getByRole("menuitem", { name: "Remove from DevLab…" }).click();
  await page.getByRole("button", { name: "Remove 1 project" }).click();
  await expect(grid.getByText("web-app")).toBeHidden();

  await page.keyboard.press("Control+r");
  const dialog = page.getByRole("dialog", { name: "New projects found" });
  await expect(dialog.getByRole("checkbox", { name: "Import web-app" })).toBeChecked();
  await dialog.getByRole("button", { name: "Import 1 project" }).click();
  await expect(grid.getByText("web-app")).toBeVisible();
});

test("stays virtualized and usable by keyboard with 1,000 projects", async ({ page }) => {
  test.slow(); // importing 1,000 projects takes a few seconds
  await importFirstFolder(page);
  await page.getByRole("button", { name: "Add projects" }).click();
  const dialog = page.getByRole("dialog", { name: "Add projects" });
  await dialog.getByRole("button", { name: "Add folder" }).click();
  await dialog.getByRole("checkbox", { name: "/mock/projects" }).click();
  await dialog.getByRole("button", { name: "Scan 1 folder" }).click();
  await dialog.getByRole("button", { name: "Import 1000 projects" }).click({ timeout: 30_000 });
  await expect(dialog).toBeHidden({ timeout: 30_000 });

  const grid = page.getByRole("grid", { name: "Projects" });
  await expect(grid).toHaveAttribute("aria-rowcount", "1003"); // 1,002 projects + header
  expect(await grid.getByRole("row").count()).toBeLessThan(60);

  // The last row is reachable by keyboard and not hidden behind anything.
  await grid.getByRole("row").nth(1).focus();
  await page.keyboard.press("End");
  const last = grid.getByRole("row").filter({ hasText: "project-1000" });
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 1 });

  // Focus survives scrolling the focused row out of view.
  await page.keyboard.press("Home");
  const first = grid.locator('[data-index="0"]');
  await expect(first).toBeFocused();
  await expect(first).toBeInViewport({ ratio: 1 });
  await grid.hover();
  await page.mouse.wheel(0, 8_000);
  await expect(first).not.toBeInViewport();
  await expect(first).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const second = grid.locator('[data-index="1"]');
  await expect(second).toBeFocused();
  await expect(second).toBeInViewport({ ratio: 1 });

  await page.keyboard.press("/");
  await page.keyboard.type("project-0777");
  await expect(grid).toHaveAttribute("aria-rowcount", "2");
});
