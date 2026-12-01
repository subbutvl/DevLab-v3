import { expect, test, type Page } from "@playwright/test";

// Mock backend (src/lib/ipc/mockScaffold.ts).

const set = (page: Page, switches: Record<string, string>) =>
  page.evaluate((values) => {
    for (const [key, value] of Object.entries(values)) {
      localStorage.setItem(`devlab.mock.${key}`, value);
    }
  }, switches);

async function openForm(page: Page, switches: Record<string, string> = {}) {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Get started" }).click();
  await set(page, switches);
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await page.getByRole("button", { name: "New project…" }).click();
  await expect(name(page)).toBeFocused();
  // Tested in new-project-git.spec.ts.
  await page.getByRole("checkbox", { name: "Create a Git repository" }).click();
  await name(page).focus();
}

const name = (page: Page) => page.getByLabel("Name", { exact: true });
const folder = (page: Page) => page.getByLabel("Folder in it (optional)");
const next = (page: Page) => page.getByRole("button", { name: "Continue…" });
const question = (page: Page) => page.getByRole("alertdialog");
const output = (page: Page) => page.getByRole("log", { name: "Output of the tool" });
const problem = (page: Page, text: string) => page.getByRole("alert").filter({ hasText: text });
const stored = (page: Page, key: string) =>
  page.evaluate((item) => sessionStorage.getItem(`devlab.mock.${item}`), key);

async function create(page: Page, project = "my-app") {
  await name(page).fill(project);
  await next(page).click();
  await question(page).getByRole("button", { name: "Create" }).click();
}

test("creates a project after its plan is confirmed, and opens it", async ({ page }) => {
  await openForm(page, { scaffoldSlow: "1500" });
  await name(page).fill("my-app");
  await folder(page).fill("apps\\web/");
  const app = page.getByRole("radio", { name: "Mock app", exact: true });
  await expect(app).toHaveAccessibleDescription("An app for tests");
  await app.check();
  await next(page).click();

  await expect(question(page)).toContainText("Create my-app?");
  const target = question(page).getByRole("list", { name: "New folder" });
  await expect(target).toHaveText("/mock/projects/apps/web/my-app");
  const command = question(page).getByRole("list", { name: "Commands" });
  await expect(command).toHaveText('"/mock/Program Files/tool" new mock-app --name my-app');
  await expect(question(page)).toContainText("Nothing is replaced");

  // Cancel has the focus, so Enter creates nothing, and the form stays.
  await expect(question(page).getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(question(page)).toBeHidden();
  expect(await stored(page, "scaffoldCreated")).toBeNull();
  await expect(name(page)).toHaveValue("my-app");

  await next(page).click();
  await question(page).getByRole("button", { name: "Create" }).click();
  // The output is plain text.
  await expect(output(page)).toContainText("Creating my-app <b>here</b>");
  await expect.poll(() => stored(page, "unsaved")).toBe('"my-app"');
  await expect(page.getByRole("heading", { level: 1, name: "my-app" })).toBeVisible();
  await expect(page.getByText("Created my-app")).toBeVisible();
  // Once, also with React's double effects in development.
  expect(await stored(page, "scaffoldCreated")).toBe("/mock/projects/apps/web/my-app;");
  await expect.poll(() => stored(page, "unsaved")).toBe("null");

  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await expect(page.getByRole("main").getByText("3 projects", { exact: false })).toBeVisible();
});

test("shows the download, every command and the changed files", async ({ page }) => {
  await openForm(page);
  const style = page.getByLabel("CSS framework");
  await expect(style).toBeHidden(); // the first template has no choice
  await page.getByRole("radio", { name: "Mock web", exact: true }).check();
  await expect(style).toHaveText("No CSS framework");
  await name(page).fill("my-app");
  await next(page).click();
  await expect(question(page)).toContainText("Mock web, No CSS framework, in this new folder:");
  await expect(question(page).getByRole("list", { name: "Changed files" })).toHaveCount(0);
  await question(page).getByRole("button", { name: "Cancel" }).click();

  await style.click();
  await page.getByRole("option", { name: "Mock CSS" }).click();
  // Another template and back keeps the choice.
  await page.getByRole("radio", { name: "Mock API", exact: true }).check();
  await expect(style).toBeHidden();
  await page.getByRole("radio", { name: "Mock web", exact: true }).check();
  await expect(style).toHaveText("Mock CSS");
  await next(page).click();

  await expect(question(page)).toContainText("create-mock 4.5.6 with Mock tool 1.2.3");
  const commands = question(page).getByRole("list", { name: "Commands" }).getByRole("listitem");
  await expect(commands).toHaveText([
    /install --ignore-scripts --mock-option-0 .* --mock-option-11$/,
    '"/mock/Program Files/tool" /mock/data/create-mock.js my-app',
  ]);
  await expect(question(page)).toContainText("create-mock 4.5.6 (up to 12 packages)");
  await expect(question(page)).toContainText("asks again in a separate window");
  const changes = question(page).getByRole("list", { name: "Changed files" });
  await expect(changes.getByRole("listitem")).toHaveText(["mock.config", "src/mock.css"]);

  // The native question can be cancelled, which creates nothing.
  await set(page, { scaffoldNoDownload: "1" });
  await question(page).getByRole("button", { name: "Create…" }).click();
  const failed = problem(page, "The project wasn't created");
  await expect(failed).toContainText("Nothing was downloaded.");
  expect(await stored(page, "scaffoldCreated")).toBeNull();

  await page.evaluate(() => {
    localStorage.removeItem("devlab.mock.scaffoldNoDownload");
  });
  await page.getByRole("button", { name: "Back to the form" }).click();
  await expect(style).toHaveText("Mock CSS");
  await next(page).click();
  await question(page).getByRole("button", { name: "Create…" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "my-app" })).toBeVisible();
  expect(await stored(page, "scaffoldStyle")).toBe("mock-css");
});

test("a long confirmation fits in the smallest window", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 });
  await openForm(page);
  await page.getByRole("radio", { name: "Mock web", exact: true }).check();
  await page.getByLabel("CSS framework").click();
  await page.getByRole("option", { name: "Mock CSS" }).click();
  await name(page).fill("my-app");
  await folder(page).fill("long-folder/".repeat(20) + "web");
  await next(page).click();
  // It's smaller while it opens, so that could hide the problem.
  await expect(question(page)).toBeVisible();
  // Not `finished`: that fails if the browser cancels an animation, as WebKit can.
  const running = "document.getAnimations().filter((a) => a.playState === 'running').length";
  await expect.poll(() => page.evaluate(running)).toBe(0);
  const box = await question(page).boundingBox();
  expect(box?.y).toBeGreaterThanOrEqual(0);
  expect((box?.y ?? 0) + (box?.height ?? Infinity)).toBeLessThanOrEqual(600);
  for (const button of ["Cancel", "Create…"]) {
    await expect(question(page).getByRole("button", { name: button })).toBeInViewport({ ratio: 1 });
  }
  // The text scrolls, and the lists keep their height.
  const commands = question(page).getByRole("list", { name: "Commands" });
  expect((await commands.boundingBox())?.height).toBeGreaterThan(120);
  // The end can be reached with the keyboard.
  const changes = question(page).getByRole("list", { name: "Changed files" });
  await changes.focus();
  await expect(changes).toBeInViewport({ ratio: 1 });
});

test("only the form scrolls, not the window", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 });
  await openForm(page);
  await next(page).scrollIntoViewIfNeeded();
  await expect(next(page)).toBeInViewport({ ratio: 1 });
  const extra = "document.documentElement.scrollHeight - document.documentElement.clientHeight";
  expect(await page.evaluate(extra)).toBe(0);
  expect(await page.evaluate("window.scrollY")).toBe(0);
});

test("shows problems with the name and the folder", async ({ page }) => {
  await openForm(page);
  for (const bad of ["My App", "--help", "a--b", "con", "../x", "a;b"]) {
    await name(page).fill(bad);
    await expect(name(page)).toHaveAttribute("aria-invalid", "true");
    await name(page).press("Enter");
    await expect(question(page)).toBeHidden();
  }
  await name(page).fill("my-app");
  await expect(name(page)).toHaveAttribute("aria-invalid", "false");
  await folder(page).fill("missing");
  await next(page).click();
  await expect(problem(page, "This folder doesn't exist.")).toBeVisible();
  // A change hides the old problem.
  await folder(page).fill("");
  await expect(problem(page, "This folder doesn't exist.")).toBeHidden();

  await set(page, { scaffold: "taken" });
  await next(page).click();
  await expect(problem(page, "There is already a file or folder")).toBeVisible();
  expect(await stored(page, "scaffoldCreated")).toBeNull();
});

test("shows why it failed and what is left, and only deletes it when asked", async ({ page }) => {
  await openForm(page, { scaffold: "fails" });
  await create(page);
  const failed = problem(page, "The project wasn't created");
  await expect(failed).toContainText("Its output says why.");
  await expect(failed).toContainText("Nothing was added to the folder that you chose.");
  await expect(failed).toContainText("/mock/data/new-projects/");
  await expect(output(page)).toContainText("The mock tool says no.");

  await page.getByRole("button", { name: /^Move to/ }).click();
  const list = question(page).getByRole("list", { name: "What is deleted" });
  await expect(list).toContainText("/mock/data/new-projects/");
  await question(page).getByRole("button", { name: "Cancel" }).click();
  expect(await stored(page, "scaffoldTrashed")).toBeNull();

  // If it can't be moved, it's still shown.
  await set(page, { scaffoldNoTrash: "1" });
  await page.getByRole("button", { name: /^Move to/ }).click();
  await question(page)
    .getByRole("button", { name: /^Move to/ })
    .click();
  await expect(page.getByText("Couldn't move the folder")).toBeVisible();
  await expect(failed).toContainText("/mock/data/new-projects/");
  await page.evaluate(() => {
    localStorage.removeItem("devlab.mock.scaffoldNoTrash");
  });
  await page.getByRole("button", { name: /^Move to/ }).click();
  await question(page)
    .getByRole("button", { name: /^Move to/ })
    .click();
  await expect(failed).not.toContainText("/mock/data/new-projects/");
  expect(await stored(page, "scaffoldTrashed")).toContain("6f1e2d3c");

  // The form still has what was typed.
  await page.getByRole("button", { name: "Back to the form" }).click();
  await expect(name(page)).toHaveValue("my-app");
});

test("doesn't mention anything left if there is nothing", async ({ page }) => {
  await openForm(page, { scaffold: "empty" });
  await create(page);
  await expect(problem(page, "The project wasn't created")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Move to/ })).toHaveCount(0);
});

test("can be cancelled, and asks before the page is left", async ({ page }) => {
  await openForm(page, { scaffoldSlow: "30000" });
  await create(page);
  await expect(output(page)).toBeVisible();
  const leave = page.getByRole("link", { name: "Library" });
  await leave.click();
  await expect(question(page)).toContainText("Stop creating the project?");
  await question(page).getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Creating my-app…")).toBeVisible();

  await leave.click();
  await question(page).getByRole("button", { name: "Stop" }).click();
  // It stays here, to show what is left.
  await expect(problem(page, "The project wasn't created")).toContainText("Cancelled.");
  await expect(page.getByRole("heading", { level: 1, name: "New project" })).toBeVisible();
  // Nothing runs any more, so leaving doesn't ask.
  await leave.click();
  await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
});

test("the Cancel button stops it", async ({ page }) => {
  await openForm(page, { scaffoldSlow: "30000" });
  await create(page);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(problem(page, "The project wasn't created")).toContainText("Cancelled.");
});

test("says that it was created if it can't be added, and tries again", async ({ page }) => {
  await openForm(page, { scaffoldSlow: "1500" });
  await create(page);
  await expect(output(page)).toBeVisible();
  // The mock treats this project's folder as missing.
  await set(page, { missing: "/mock/projects/my-app" });
  const failed = problem(page, "The project was created, but couldn't be added to DevLab");
  await expect(failed).toContainText("/mock/projects/my-app");
  await page.evaluate(() => {
    localStorage.removeItem("devlab.mock.missing");
  });
  await page.getByRole("button", { name: "Try to add it again" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "my-app" })).toBeVisible();
  // It wasn't created again.
  expect(await stored(page, "scaffoldCreated")).toBe("/mock/projects/my-app;");
});

test("needs a scan root", async ({ page }) => {
  await page.goto("/onboarding");
  await expect(page.getByRole("button", { name: "Get started" })).toBeVisible();
  await page.goto("/projects/new");
  // Like a click, this waits until the page has loaded. That can take more than the 5 s of
  // `expect` on a busy computer. If it never loads, the test still fails.
  await page.getByText("Add a scan root first").waitFor();
  await page.getByRole("button", { name: "Open scan roots" }).click();
  await expect(page.getByRole("link", { name: "Scan roots" })).toBeVisible();
});
