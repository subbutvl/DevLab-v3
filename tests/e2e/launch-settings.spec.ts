import { expect, test, type Page } from "@playwright/test";

// Mock backend: VS Code and Cursor are installed, Rider isn't. It records each launch in
// sessionStorage. The database is in memory, so only the reset test reloads the page.

async function importFirstFolder(page: Page) {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await expect(page.getByRole("grid", { name: "Projects" })).toBeVisible();
}

const launches = (page: Page) =>
  page.evaluate(() => sessionStorage.getItem("devlab.mock.launches") ?? "[]");

async function expectLaunches(page: Page, expected: string[]) {
  await expect.poll(() => launches(page)).toBe(JSON.stringify(expected));
}

async function openSettings(page: Page, section: string) {
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: section, exact: true }).click();
}

const openProjects = (page: Page) =>
  page.getByRole("link", { name: "Projects", exact: true }).click();

test("opens a project in the editor, terminal and file manager", async ({ page }) => {
  await importFirstFolder(page);
  // A double click opens it only once.
  await page.getByRole("button", { name: "Open in VS Code: api" }).dblclick();
  await page.getByRole("button", { name: "Open in Windows Terminal: api" }).click();
  await page.getByRole("button", { name: /^Show in (Explorer|Finder): api$/ }).click();
  await expectLaunches(page, [
    "editor vscode /mock/projects/api",
    "terminal windows-terminal /mock/projects/api",
    "reveal /mock/projects/api",
  ]);
});

test("keeps the row actions in view in the smallest window", async ({ page }) => {
  await importFirstFolder(page);
  const open = page.getByRole("button", { name: "Open in VS Code: api" });
  const menu = page.getByRole("button", { name: "Actions for api" });
  for (const width of [1280, 960]) {
    await page.setViewportSize({ width, height: 600 });
    await expect(open).toBeInViewport({ ratio: 1 });
    await expect(menu).toBeInViewport({ ratio: 1 });
  }
  await menu.click();
  await expect(page.getByRole("menuitem", { name: "Open with…" })).toBeVisible();
});

test("remembers the editor chosen for one project", async ({ page }) => {
  await importFirstFolder(page);
  await page.getByRole("button", { name: "Actions for api" }).click();
  await page.getByRole("menuitem", { name: "Open with…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("radio", { name: "Default editor (VS Code)" })).toBeChecked();
  await expect(dialog.getByRole("radio", { name: "Rider" })).toBeDisabled();
  await dialog.getByRole("radio", { name: "Cursor" }).check();
  await dialog.getByRole("button", { name: "Open" }).click();
  await expectLaunches(page, ["editor cursor /mock/projects/api"]);

  // Only for that project.
  await expect(page.getByRole("button", { name: "Open in Cursor: api" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open in VS Code: web-app" })).toBeVisible();

  await page.getByRole("button", { name: "Actions for api" }).click();
  await page.getByRole("menuitem", { name: "Open with…" }).click();
  await dialog.getByRole("radio", { name: "Default editor (VS Code)" }).check();
  await dialog.getByRole("button", { name: "Open" }).click();
  await expect(page.getByRole("button", { name: "Open in VS Code: api" })).toBeVisible();
});

test("a failed launch says so and links to the app settings", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("devlab.mock.launchFails", "1");
  });
  await importFirstFolder(page);
  await page.getByRole("button", { name: "Open in VS Code: api" }).click();
  await expect(page.getByText("Couldn't open api in VS Code")).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy details" })).toBeVisible();
  await page.getByRole("button", { name: "Open settings" }).click();
  await expect(page.getByRole("heading", { name: "Apps", exact: true })).toBeVisible();
});

test("changes default apps, and adds and removes a custom one", async ({ page }) => {
  await importFirstFolder(page);
  await openSettings(page, "Apps");
  const editors = page.getByRole("group", { name: "Default editor" });
  await expect(editors.getByRole("radio", { name: "VS Code" })).toBeChecked();
  await expect(editors.getByRole("radio", { name: "Rider" })).toBeDisabled();
  await editors.getByRole("radio", { name: "Cursor" }).click();
  await expect(editors.getByRole("radio", { name: "Cursor" })).toBeChecked();

  await page.getByRole("button", { name: "Add editor…" }).click();
  await expect(page.getByLabel("Arguments")).toHaveValue("{path}");
  await page.getByLabel("Name", { exact: true }).fill("Zed");
  await page.getByRole("button", { name: "Choose program…" }).click();
  await expect(page.getByText("Added Zed")).toBeVisible();
  // Adding a program doesn't make it the default.
  await expect(editors.getByRole("radio", { name: "Cursor" })).toBeChecked();
  await editors.getByRole("radio", { name: "Zed" }).click();
  await expect(editors.getByRole("radio", { name: "Zed" })).toBeChecked();

  await openProjects(page);
  await expect(page.getByRole("button", { name: "Open in Zed: api" })).toBeVisible();

  await openSettings(page, "Apps");
  await page.getByRole("button", { name: "Remove Zed" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(editors.getByRole("radio", { name: "Zed" })).toBeHidden();
  await openProjects(page);
  await expect(page.getByRole("button", { name: "Open in VS Code: api" })).toBeVisible();
});

test("changes dates, the import workspace, the depth and the ignore patterns", async ({ page }) => {
  await importFirstFolder(page);
  const grid = page.getByRole("grid", { name: "Projects" });
  await expect(grid.getByText("2h ago")).toBeVisible();
  await page.getByRole("button", { name: "New workspace" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Work");
  await page.getByRole("button", { name: "Create workspace" }).click();

  await openSettings(page, "General");
  await page
    .getByRole("radiogroup", { name: "Dates" })
    .getByRole("radio", { name: "Date" })
    .click();
  const workspace = page.getByRole("combobox", { name: "Import new projects into" });
  await expect(workspace).toHaveText("Personal");
  await workspace.click();
  await page.getByRole("option", { name: "Work" }).click();
  await expect(workspace).toHaveText("Work");
  await openProjects(page);
  await expect(grid.getByText("2h ago")).toBeHidden();

  await openSettings(page, "Scan roots");
  const depth = page.getByRole("combobox", { name: "Depth of /mock/projects" });
  await expect(depth).toHaveText("4");
  await depth.click();
  await page.getByRole("option", { name: "6" }).click();
  await expect(depth).toHaveText("6");

  const ignore = page.getByLabel("Also ignore");
  const save = page.getByRole("button", { name: "Save" });
  await ignore.fill("archive\n*");
  await expect(page.getByText('"*" would skip every folder.')).toBeVisible();
  await expect(save).toBeDisabled();
  await ignore.fill("archive\n*-backup");
  await save.click();
  await expect(page.getByText("Ignore patterns saved")).toBeVisible();

  // New imports go to the chosen workspace.
  await openProjects(page);
  await page.getByRole("button", { name: "Actions for api" }).click();
  await page.getByRole("menuitem", { name: "Remove from DevLab…" }).click();
  await page.getByRole("button", { name: "Remove 1 project" }).click();
  await page.getByRole("button", { name: "Rescan" }).click();
  const dialog = page.getByRole("dialog", { name: "New projects found" });
  await expect(dialog.getByRole("combobox")).toHaveText("Work");
});

test("shows the data folder; a reset needs two steps and starts over", async ({ page }) => {
  await importFirstFolder(page);
  await openSettings(page, "About");
  await expect(page.getByText("com.devlab.desktop")).toBeVisible();
  await page.getByRole("button", { name: /^Show in/ }).click();
  await expectLaunches(page, ["reveal data folder"]);

  const reset = page.getByRole("button", { name: "Reset…" });
  const dialog = page.getByRole("alertdialog");
  await reset.click();
  await expect(dialog.getByText("where your library is")).toBeVisible();
  await expect(
    dialog.getByText("Your project folders, your library and their files are not touched."),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await openProjects(page);
  await expect(page.getByText("2 projects", { exact: false }).first()).toBeVisible();

  await openSettings(page, "About");
  await reset.click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  const confirm = dialog.getByRole("button", { name: "Reset all data" });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("textbox").fill("rese");
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("textbox").fill("reset");
  await confirm.click();
  await expect(page.getByRole("heading", { name: "Welcome to DevLab" })).toBeVisible();
});
