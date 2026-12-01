import { expect, test, type Page } from "@playwright/test";

// The repository, the first commit and the editor of new projects. Mock backend
// (src/lib/ipc/mock.ts and mockGit.ts): a new repository has .gitignore and src/app.txt.

const token = ["gh", "p_", "aB3dE5fG7hJ9kL2mN4pQ6rS8tV1wX3yZ5aB7"].join("");

const set = (page: Page, switches: Record<string, string>) =>
  page.evaluate((values) => {
    for (const [key, value] of Object.entries(values)) {
      localStorage.setItem(`devlab.mock.${key}`, value);
    }
  }, switches);
const unset = (page: Page, name: string) =>
  page.evaluate((key) => {
    localStorage.removeItem(`devlab.mock.${key}`);
  }, name);

async function openForm(page: Page, switches: Record<string, string> = {}) {
  await page.goto("/onboarding");
  await set(page, switches);
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await page.getByRole("button", { name: "New project…" }).click();
  await button(page, "Mock API").click();
  await page.getByLabel("Name", { exact: true }).fill("my-app");
}

const PATH = "/mock/projects/my-app";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const question = (page: Page) => page.getByRole("alertdialog");
const form = (page: Page) => page.getByRole("form", { name: "First commit of my-app" });
const opened = (page: Page) =>
  expect(page.getByRole("heading", { level: 1, name: "my-app" })).toBeVisible();
const stored = (page: Page, key: string) =>
  page.evaluate((name) => sessionStorage.getItem(`devlab.mock.${name}`), key);

/** Confirms the project, and waits for its first commit. */
async function showCommit(page: Page, switches: Record<string, string> = {}) {
  await openForm(page, switches);
  await button(page, "Continue…").click();
  await question(page).getByRole("button", { name: "Create" }).click();
  await expect(form(page)).toBeVisible();
}

test("creates a repository, and commits exactly the files that were shown", async ({ page }) => {
  await openForm(page);
  await expect(page.getByRole("checkbox", { name: "Create a Git repository" })).toBeChecked();
  await button(page, "Continue…").click();
  await expect(question(page)).toContainText("DevLab also creates a Git repository in it");
  expect(await stored(page, "gitInit")).toBeNull();
  await question(page).getByRole("button", { name: "Create" }).click();

  const files = form(page).getByRole("list", { name: "Files in the first commit" });
  await expect(files.getByRole("listitem")).toHaveText([".gitignore", "src/app.txt"]);
  await expect(form(page)).toContainText("exactly these 2 files, on the branch main");
  await expect(form(page)).toContainText("As Mock User <mock@example.com>");
  // It's created, but nothing is staged or committed yet.
  expect(await stored(page, "gitInit")).toBe(PATH);
  expect(await stored(page, "freshStaged")).toBeNull();

  const message = form(page).getByLabel("Commit message");
  await expect(message).toHaveValue("Initial commit");
  await message.fill("Start the app");
  await message.press("Enter");
  await expect(page.getByText(/^Committed abc123/)).toBeVisible();
  await opened(page);
  expect(JSON.parse((await stored(page, "freshStaged")) ?? "")).toEqual([
    ".gitignore",
    "src/app.txt",
  ]);
  expect(await stored(page, "freshCommitted")).toBe("Start the app");
  // The editor only opens if the user wants it.
  expect(await stored(page, "launches")).toBeNull();
});

test("stages and commits nothing without trust, or if it's skipped", async ({ page }) => {
  await showCommit(page, { noTrust: "1" });
  await button(page, "Commit…").click();
  await expect(form(page)).toContainText("Nothing was staged or committed");
  expect(await stored(page, "freshStaged")).toBeNull();
  await button(page, "Open the project without a commit").click();
  await opened(page);
  expect(await stored(page, "freshCommitted")).toBeNull();
});

test("only the Commit button submits the form", async ({ page }) => {
  // A button without a type also submits its form. Here, that could commit. The form was
  // already gone, and only this warning showed the mistake.
  const warnings: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Form submission canceled")) warnings.push(message.text());
  });
  await showCommit(page, { gitState: "identity" });
  for (const name of ["Check again", "Open the project without a commit"]) {
    await expect(button(page, name)).toHaveAttribute("type", "button");
  }
  await expect(button(page, "Commit…")).toHaveAttribute("type", "submit");
  await button(page, "Open the project without a commit").click();
  await opened(page);
  expect(warnings).toEqual([]);
  expect(await stored(page, "freshStaged")).toBeNull();
});

test("asks before it commits a possible secret", async ({ page }) => {
  await showCommit(page, { libraryDiffLine: `key = "${token}"` });
  await button(page, "Commit…").click();
  await expect(question(page)).toContainText("possible secret");
  await expect(question(page)).not.toContainText(token);
  await question(page).getByRole("button", { name: "Cancel" }).click();
  await expect(form(page)).toContainText("Nothing was committed. The files are staged.");
  expect(await stored(page, "freshCommitted")).toBeNull();

  // Trying again works, because the files are still shown.
  await unset(page, "libraryDiffLine");
  await button(page, "Commit…").click();
  await expect(page.getByText(/^Committed abc123/)).toBeVisible();
  expect(await stored(page, "freshCommitted")).toBe("Initial commit");
});

test("commits nothing if another program stages a file", async ({ page }) => {
  await showCommit(page, { gitOtherStages: "1" });
  await button(page, "Commit…").click();
  await expect(form(page).getByRole("alert")).toContainText("Another program staged other.txt");
  expect(await stored(page, "freshCommitted")).toBeNull();
  // Now it's shown too, so the user can decide.
  const files = form(page).getByRole("list", { name: "Files in the first commit" });
  await expect(files.getByRole("listitem")).toHaveText([".gitignore", "src/app.txt", "other.txt"]);
});

test("shows why a commit failed, and can try again", async ({ page }) => {
  await showCommit(page, { hookFails: "1" });
  await button(page, "Commit…").click();
  await expect(form(page).getByRole("alert")).toContainText("pre-commit: lint failed");
  expect(await stored(page, "freshCommitted")).toBeNull();
  await unset(page, "hookFails");
  await button(page, "Commit…").click();
  await expect(page.getByText(/^Committed abc123/)).toBeVisible();
  await opened(page);
});

test("commits nothing until git knows a name and email", async ({ page }) => {
  await showCommit(page, { gitState: "identity" });
  await expect(form(page)).toContainText("Git doesn't know your name and email yet.");
  await form(page).getByLabel("Commit message").press("Enter");
  await unset(page, "gitState");
  await button(page, "Check again").click();
  await expect(form(page)).toContainText("As Mock User");
  await expect(form(page)).not.toContainText("Git doesn't know");
  // Enter did nothing before.
  expect(await stored(page, "freshStaged")).toBeNull();
});

test("the project stays if its repository can't be created", async ({ page }) => {
  await openForm(page, { gitInitFails: "1" });
  await button(page, "Continue…").click();
  await question(page).getByRole("button", { name: "Create" }).click();
  const alert = page.getByRole("alert").filter({ hasText: "my-app was created" });
  await expect(alert).toContainText("without a Git repository");
  await expect(alert).toContainText("Git couldn't set up the folder.");
  await unset(page, "gitInitFails");
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(form(page)).toBeVisible();
});

for (const [state, text] of [
  ["inRepository", "The folder is already in a Git repository"],
  ["missing", "Git wasn't found"],
] as const) {
  test(`says before that there won't be a repository: ${state}`, async ({ page }) => {
    await openForm(page, { scaffoldGit: state });
    await button(page, "Continue…").click();
    await expect(question(page)).toContainText(text);
    await question(page).getByRole("button", { name: "Create" }).click();
    await opened(page);
    expect(await stored(page, "gitInit")).toBeNull();
  });
}

test("can open the project in the editor, without a repository", async ({ page }) => {
  await openForm(page);
  await page.getByRole("checkbox", { name: "Create a Git repository" }).click();
  const editor = page.getByRole("checkbox", { name: /^Open it in / });
  await expect(editor).not.toBeChecked();
  await editor.click();
  await button(page, "Continue…").click();
  await expect(question(page)).not.toContainText("Git");
  await expect(question(page)).toContainText("At the end, the project opens in");
  expect(await stored(page, "launches")).toBeNull();
  await question(page).getByRole("button", { name: "Create" }).click();
  await opened(page);
  await expect.poll(() => stored(page, "launches")).toContain(PATH);
  expect(await stored(page, "gitInit")).toBeNull();
});

test("the first commit also has the files from the library", async ({ page }) => {
  await openForm(page);
  await page.getByRole("button", { name: "Back to projects" }).click();
  await page.getByRole("link", { name: "Library" }).click();
  await page.getByRole("radio", { name: "Kits", exact: true }).click();
  await button(page, "Open a library…").click();
  await expect(page.getByRole("grid", { name: "Kits" })).toBeVisible();
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await button(page, "New project…").click();
  await button(page, "Mock API").click();
  await page.getByLabel("Name", { exact: true }).fill("my-app");
  await page.getByLabel("AI kit", { exact: true }).click();
  await page.getByRole("option", { name: "Small kit", exact: true }).click();
  await button(page, "Continue…").click();
  await question(page).getByRole("button", { name: "Create" }).click();

  // First the kit, so that it's part of the commit.
  await expect(page.getByRole("grid", { name: "Files to apply" })).toBeVisible();
  expect(await stored(page, "gitInit")).toBeNull();
  await button(page, "Skip this step").click();
  await expect(form(page)).toBeVisible();
  expect(await stored(page, "gitInit")).toBe(PATH);
  // Only at the very end: before, it would cover buttons.
  await expect(page.getByText("Created my-app")).toHaveCount(0);
  await button(page, "Open the project without a commit").click();
  await expect(page.getByText("Created my-app")).toBeVisible();
});
