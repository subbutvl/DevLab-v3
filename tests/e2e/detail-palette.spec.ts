import { expect, test, type Page } from "@playwright/test";

// Mock backend: "web-app" has a README, scripts and dependencies. Launches and opened links
// are recorded in sessionStorage. The database is in memory, so nothing reloads the page.

async function importFirstFolder(page: Page) {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await expect(page.getByRole("grid", { name: "Projects" })).toBeVisible();
}

const grid = (page: Page) => page.getByRole("grid", { name: "Projects" });
const row = (page: Page, name: string) => grid(page).getByRole("row").filter({ hasText: name });
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const palette = (page: Page) => page.getByRole("dialog", { name: "Command palette" });

async function openDetails(page: Page, name: string) {
  await grid(page).getByText(name, { exact: true }).click();
  await expect(heading(page, name)).toBeVisible();
}

async function expectLaunches(page: Page, expected: string[]) {
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("devlab.mock.launches") ?? "[]"))
    .toBe(JSON.stringify(expected));
}

test("a README that loads slowly doesn't move the other panels", async ({ page }) => {
  // The code that shows Markdown loads on demand. Until then, there's a short placeholder.
  let show = () => {};
  const held = new Promise<void>((resolve) => {
    show = resolve;
  });
  await page.route("**/common/Markdown.tsx*", async (route) => {
    await held;
    await route.continue();
  });
  await importFirstFolder(page);
  await row(page, "web-app").focus();
  await page.keyboard.press("Enter");
  const scripts = page.getByText("Scripts", { exact: true });
  await expect(page.getByRole("status", { name: "Loading the README" })).toBeVisible();
  const before = await scripts.boundingBox();
  expect(before).not.toBeNull();
  show();
  await expect(page.getByRole("status", { name: "Loading the README" })).toBeHidden();
  // Otherwise, a click at that moment would miss the panel.
  expect((await scripts.boundingBox())?.y).toBe(before?.y);
});

test("shows a project's details and goes back to the same row", async ({ page }) => {
  await importFirstFolder(page);
  await page.getByRole("searchbox").fill("web");
  await expect(grid(page).getByRole("row")).toHaveCount(2);
  await row(page, "web-app").focus();
  await page.keyboard.press("Enter");
  await expect(heading(page, "web-app")).toBeFocused();

  await expect(page.getByRole("region", { name: "Info" })).toContainText("/mock/projects/web-app");
  const git = page.getByRole("region", { name: "Git" });
  await expect(git).toContainText("feature/login");
  await expect(git).toContainText("1 changed file, 2 new items");
  await expect(git).toContainText("2 to push");
  await expect(page.getByRole("region", { name: "Stacks" })).toContainText("@mock/storefront");
  await expect(page.getByRole("tab", { name: "AI Context" })).toBeEnabled();

  await page.getByText("Scripts", { exact: true }).click();
  await expect(page.getByText("tsc -b && vite build")).toBeVisible();
  await page.getByText("Dependencies", { exact: true }).click();
  await page.getByLabel("Filter dependencies").fill("TYPE");
  await expect(page.getByRole("region", { name: "React: development" })).toContainText(
    "typescript",
  );
  await expect(page.getByRole("region", { name: "React: runtime" })).toBeHidden();

  await page.getByRole("link", { name: "Back to projects" }).click();
  await expect(page.getByRole("searchbox")).toHaveValue("web");
  await expect(row(page, "web-app")).toBeFocused();
});

test("renders the README safely and opens links in the browser", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await importFirstFolder(page);
  await openDetails(page, "web-app");
  const readme = page.getByRole("region", { name: "README.md" });
  await expect(readme.getByRole("heading", { name: "Usage" })).toBeVisible();
  await expect(readme.locator(".hljs-keyword").first()).toBeVisible();

  expect(await page.evaluate(() => "pwned" in globalThis)).toBe(false);
  await expect(readme.locator("img, script, [href]")).toHaveCount(0);
  await readme.getByRole("link", { name: "the website" }).click();
  await readme.getByRole("link", { name: "Screenshot" }).click({ button: "middle" });
  await readme.getByText("this", { exact: true }).click();
  await readme.getByRole("link", { name: "Build" }).click();
  await page
    .getByRole("region", { name: "Git" })
    .getByRole("link", { name: "https://example.com/web-app.git" })
    .click();
  await expectLaunches(page, [
    "link https://example.com/docs",
    "link https://example.com/build",
    "link https://example.com/web-app",
  ]);
  await expect(heading(page, "web-app")).toBeVisible();
  expect(page.context().pages()).toHaveLength(1);
  expect(requests.filter((url) => url.includes("example.com"))).toEqual([]);
});

test("keeps favorites, pins, tags and notes", async ({ page }) => {
  await importFirstFolder(page);
  // "web-app" is more recent, so it's first until "api" is pinned.
  await expect(grid(page).getByRole("row").nth(1)).toContainText("web-app");
  await openDetails(page, "api");
  await page.getByRole("button", { name: "Favorite api" }).click();
  await page.getByRole("button", { name: "Pin api" }).click();

  const tag = page.getByRole("combobox", { name: "New tag" });
  for (const name of ["Client", "client", "old"]) {
    await tag.fill(name);
    await tag.press("Enter");
    await expect(tag).toHaveValue("");
  }
  const tags = page.getByRole("list", { name: "Tags" }).getByRole("listitem");
  await expect(tags).toHaveText(["Client", "old"]);
  await page.getByRole("button", { name: "Remove tag old" }).click();
  await expect(tags).toHaveText(["Client"]);

  // Left before the save delay is over.
  await page.getByRole("textbox", { name: "Notes" }).fill("Ask about the invoice");
  await page.getByRole("link", { name: "Back to projects" }).click();

  await expect(grid(page).getByRole("row").nth(1)).toContainText("api");
  await page.getByRole("button", { name: "Favorites" }).click();
  await expect(grid(page).getByRole("row")).toHaveCount(2);
  await page.getByRole("button", { name: "Reset filters" }).click();
  for (const text of ["invoice", "CLIENT"]) {
    await page.getByRole("searchbox").fill(text);
    await expect(grid(page).getByRole("row")).toHaveCount(2);
    await expect(row(page, "api")).toBeVisible();
  }

  await openDetails(page, "api");
  await expect(page.getByRole("textbox", { name: "Notes" })).toHaveValue("Ask about the invoice");
});

test("tags and favorites several projects at once", async ({ page }) => {
  await importFirstFolder(page);
  await page.getByRole("checkbox", { name: "Select all projects" }).click();
  const bar = page.getByRole("toolbar", { name: "Selected projects" });
  await bar.getByRole("button", { name: "Favorite" }).click();
  await expect(page.getByRole("button", { name: "Favorite api" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(bar.getByRole("button", { name: "Remove from favorites" })).toBeVisible();

  await bar.getByRole("button", { name: "Add tag…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("list", { name: "Projects to tag" })).toContainText("web-app");
  await dialog.getByRole("button", { name: "Add tag" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Enter a tag.");
  await dialog.getByLabel("New tag").fill("demo");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Tags" }).click();
  await page.keyboard.press("Escape");
  await expect(row(page, "api")).toContainText("demo");
  await expect(row(page, "web-app")).toContainText("demo");
});

test("moves and removes a project from its details, after confirming", async ({ page }) => {
  await importFirstFolder(page);
  await page.getByRole("button", { name: "New workspace" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Work");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await openDetails(page, "api");

  const workspace = page.getByRole("region", { name: "Info" }).getByRole("combobox");
  await workspace.click();
  await page.getByRole("option", { name: "Work" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox")).toHaveText("Work");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(workspace).toHaveText("Personal");

  await workspace.click();
  await page.getByRole("option", { name: "Work" }).click();
  await dialog.getByRole("button", { name: "Move 1 project" }).click();
  await expect(workspace).toHaveText("Work");
  await expect(page.getByRole("button", { name: "Work 1 project" })).toBeVisible();

  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Remove from DevLab…" }).click();
  await page.getByRole("button", { name: "Remove 1 project" }).click();
  await expect(page.getByText("Removed 1 project from DevLab")).toBeVisible();
  await expect(grid(page).getByRole("row")).toHaveCount(2);
});

test("finds the new folder of a missing project", async ({ page }) => {
  await importFirstFolder(page);
  await openDetails(page, "api");
  await page.getByRole("textbox", { name: "Notes" }).fill("Keep me");
  await page.evaluate(() => {
    localStorage.setItem("devlab.mock.missing", "/mock/projects/api");
  });
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Refresh" }).click();
  const banner = page.getByRole("alert").filter({ hasText: "folder is gone" });
  await expect(banner).toBeVisible();
  await expect(page.getByRole("button", { name: "Open in VS Code" })).toBeDisabled();
  await expect(page.getByText("README not available")).toBeVisible();

  await banner.getByRole("button", { name: "Locate…" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("/mock/projects/api");
  await expect(dialog).toContainText("/mock/projects/moved");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(banner).toBeVisible();

  await banner.getByRole("button", { name: "Locate…" }).click();
  await dialog.getByRole("button", { name: "Use this folder" }).click();
  await expect(heading(page, "moved")).toBeVisible();
  await expect(banner).toBeHidden();
  await expect(page.getByRole("textbox", { name: "Notes" })).toHaveValue("Keep me");
  await expect(page.getByRole("button", { name: "Open in VS Code" })).toBeEnabled();
});

test("opens projects from the command palette with the keyboard", async ({ page }) => {
  await importFirstFolder(page);
  const search = page.getByRole("combobox", { name: "Search projects and commands" });
  const options = palette(page).getByRole("option");

  await page.keyboard.press("Control+k");
  await expect(search).toBeFocused();
  await page.keyboard.press("Control+k"); // already open
  await page.keyboard.type("storefront"); // the package name
  await expect(options).toHaveCount(1);
  await expect(palette(page)).toContainText("Open in VS Code");
  await page.keyboard.press("Enter");
  await expect(palette(page)).toBeHidden();

  await page.keyboard.press("Control+k");
  await page.keyboard.type("api");
  await page.keyboard.press("Alt+Enter");
  await expectLaunches(page, [
    "editor vscode /mock/projects/web-app",
    "terminal windows-terminal /mock/projects/api",
  ]);

  // The most recently opened project comes first.
  await page.keyboard.press("Control+k");
  await expect(options.nth(0)).toContainText("api");
  await expect(options.nth(1)).toContainText("web-app");
  await page.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+Enter");
  await expect(heading(page, "web-app")).toBeVisible();

  await page.keyboard.press("Control+k");
  await page.keyboard.type("zzzz");
  await expect(palette(page)).toContainText("Nothing matches.");
  await page.keyboard.press("Escape");
  await expect(palette(page)).toBeHidden();
});

test("runs commands from the command palette", async ({ page }) => {
  await importFirstFolder(page);
  const run = async (query: string) => {
    await page.keyboard.press("Control+k");
    await expect(palette(page)).toBeVisible();
    await page.keyboard.type(query);
    await page.keyboard.press("Enter");
    await expect(palette(page)).toBeHidden();
  };

  await run("dark theme");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await run("toggle theme");
  await expect(page.locator("html")).not.toHaveClass(/dark/);

  await run("new workspace");
  await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
  await page.keyboard.press("Control+k"); // doesn't cover the dialog
  await expect(palette(page)).toBeHidden();
  await page.keyboard.type("Work");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeHidden();

  await run("settings");
  await expect(page).toHaveURL(/\/settings\/general$/);
  await run("switch work");
  await expect(heading(page, "Work")).toBeVisible();
  await run("rescan");
  await expect(page.getByText("Rescan finished")).toBeVisible();
});
