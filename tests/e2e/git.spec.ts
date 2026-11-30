import { expect, test, type Page } from "@playwright/test";

// Mock backend: the changes of every repository are in src/lib/ipc/mockGit.ts, in memory.

async function openGit(page: Page, switches: Record<string, string> = {}) {
  await page.goto("/onboarding");
  await page.evaluate((values) => {
    for (const [key, value] of Object.entries(values)) {
      localStorage.setItem(`devlab.mock.${key}`, value);
    }
  }, switches);
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await page.getByRole("grid").getByText("web-app", { exact: true }).click();
  await page.getByRole("tab", { name: "Git" }).click();
  await expect(list(page)).toBeVisible();
}

const list = (page: Page) => page.getByRole("grid", { name: "Changed files" });
const row = (page: Page, text: string) => list(page).getByRole("row").filter({ hasText: text });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const diff = (page: Page, path: string) => page.getByRole("region", { name: `Diff of ${path}` });
const subject = (page: Page) => page.getByRole("textbox", { name: "Commit message" });
const commitButton = (page: Page) => page.getByRole("button", { name: /^Commit \d/ });

test("shows each kind of diff", async ({ page }) => {
  await openGit(page);
  await row(page, "main.ts").click();
  await expect(diff(page, "src/main.ts")).toContainText("answer: number = 42");
  await expect(page.getByRole("region", { name: "Diff", exact: true })).toContainText("+1 -1");

  await row(page, "guide.md").click(); // a new file, so git has no diff
  await expect(diff(page, "docs/guide.md")).toContainText("+");

  await row(page, "long.ts").click();
  await expect(page.getByText("Only its beginning is shown.")).toBeVisible();
  expect(await diff(page, "src/long.ts").locator("div").count()).toBeLessThan(200);

  await row(page, "logo.png").click();
  await expect(page.getByText("Not a text file")).toBeVisible();
  await row(page, "data.bin").click();
  await expect(page.getByText("This new file isn't text")).toBeVisible();
  await row(page, "renamed.md").click();
  await expect(
    page.getByRole("heading", { name: "docs/first.md → docs/renamed.md" }),
  ).toBeVisible();

  // A nested repository is for other programs.
  await row(page, "vendor").click();
  await expect(page.getByText("This folder is a git repository of its own.")).toBeVisible();
  await expect(button(page, "Stage vendor/lib/")).toHaveCount(0);
});

test("changes nothing until the repository is trusted", async ({ page }) => {
  await openGit(page, { noTrust: "1" });
  await button(page, "Stage src/main.ts").click();
  await expect(button(page, "Stage src/main.ts")).toBeEnabled();
  await expect(button(page, "Unstage src/main.ts")).toHaveCount(0);
  await subject(page).fill("My work");
  await commitButton(page).click();
  await expect(commitButton(page)).toBeEnabled();
  await expect(subject(page)).toHaveValue("My work");
  await expect(row(page, "logo.png")).toBeVisible();

  await page.evaluate(() => {
    localStorage.removeItem("devlab.mock.noTrust");
  });
  await button(page, "Stage src/main.ts").click();
  await expect(button(page, "Unstage src/main.ts")).toBeVisible();
});

test("stages, unstages and commits", async ({ page }) => {
  await openGit(page);
  await row(page, "main.ts").click();
  await button(page, "Stage src/main.ts").click();
  await expect(button(page, "Unstage src/main.ts")).toBeVisible();
  // The same file stays open in its new group.
  await expect(row(page, "main.ts")).toHaveAttribute("aria-selected", "true");

  // Both halves of a rename go together.
  await button(page, "Unstage docs/renamed.md").click();
  await expect(button(page, "Stage docs/first.md")).toBeVisible();
  await expect(button(page, "Stage docs/renamed.md")).toBeVisible();

  await button(page, "Unstage all: Staged").click();
  await expect(page.getByText("Nothing is staged.")).toBeVisible();
  await expect(commitButton(page)).toBeDisabled();

  await button(page, "Stage all: Changes").click();
  await expect(page.getByText("As Mock User <mock@example.com>")).toBeVisible();
  await expect(commitButton(page)).toBeDisabled(); // no message yet
  await subject(page).fill("Change the answer");
  // Other tabs don't lose the message.
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.getByRole("tab", { name: "Git" }).click();
  await expect(subject(page)).toHaveValue("Change the answer");
  await subject(page).press("ControlOrMeta+Enter");
  await expect(page.getByText("Committed abc1231")).toBeVisible();
  await expect(subject(page)).toHaveValue("");
  await expect(row(page, "main.ts")).toHaveCount(0);
  await expect(row(page, "guide.md")).toBeVisible();
  await expect(page.getByText("Refreshed web-app")).toHaveCount(0);
});

test("works with the keyboard", async ({ page }) => {
  await openGit(page);
  await list(page).getByRole("row").first().focus();
  await page.keyboard.press("End");
  await expect(row(page, "vendor")).toBeFocused();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowDown");
  await expect(row(page, "renamed.md")).toBeFocused();
  await row(page, "main.ts").focus();
  await page.keyboard.press("Enter");
  await expect(diff(page, "src/main.ts")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(button(page, "Unstage src/main.ts")).toBeVisible();
  // The focus goes to the next file, so the key can stage several. The last one is followed.
  await expect(row(page, "old-name.ts")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(row(page, "long.ts")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(button(page, "Unstage src/long.ts")).toBeVisible();
  await expect(row(page, "long.ts")).toBeFocused();
});

test("keeps the message and shows the output when a hook stops a commit", async ({ page }) => {
  await openGit(page, { hookFails: "1" });
  await subject(page).fill("Try this");
  await commitButton(page).click();
  const form = page.getByRole("form", { name: "Commit" });
  await expect(form.getByRole("alert")).toContainText("pre-commit: lint failed");
  await expect(form.getByRole("button", { name: /terminal/i })).toBeVisible();
  await button(page, "Close the error").click();
  await expect(form.getByRole("alert")).toHaveCount(0);
  await expect(subject(page)).toHaveValue("Try this");
});

test("leaves merges to other programs", async ({ page }) => {
  await openGit(page, { gitState: "merge" });
  await expect(page.getByRole("alert")).toContainText("A merge is in progress.");
  await row(page, "fight.ts").click();
  await expect(
    page.getByText("Resolve the conflict in an editor or terminal first."),
  ).toBeVisible();
  await expect(button(page, "Stage src/fight.ts")).toHaveCount(0);
  await subject(page).fill("No");
  await expect(commitButton(page)).toBeDisabled();
});

test("explains a missing name and email", async ({ page }) => {
  await openGit(page, { gitState: "identity" });
  await subject(page).fill("No");
  await expect(page.getByText("Git doesn't know your name and email yet.")).toBeVisible();
  await expect(commitButton(page)).toBeDisabled();
});

test("doesn't stage everything when the list isn't complete", async ({ page }) => {
  await openGit(page, { gitState: "many" });
  await expect(page.getByText("Only the first 5000 of 6000 changes are shown.")).toBeVisible();
  await expect(button(page, "Stage all: New files")).toHaveCount(0);
  expect(await list(page).getByRole("row").count()).toBeLessThan(80);
  await list(page).getByRole("row").first().focus();
  await page.keyboard.press("End");
  await expect(row(page, "file-5000.txt")).toBeFocused();
});

test("lists trusted repositories in the settings, and removes them", async ({ page }) => {
  await openGit(page);
  await button(page, "Stage src/main.ts").click();
  await expect(button(page, "Unstage src/main.ts")).toBeVisible();

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Git", exact: true }).click();
  const trusted = page.getByRole("list", { name: "Trusted repositories" });
  await expect(trusted).toContainText("/mock/projects/web-app");
  await button(page, "Remove /mock/projects/web-app").click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("/mock/projects/web-app");
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("You haven't trusted any yet.")).toBeVisible();
});
