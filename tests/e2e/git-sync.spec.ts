import { expect, test, type Locator, type Page } from "@playwright/test";

// Mock backend (src/lib/ipc/mockGit.ts): "feature/login" is only local at first, and
// "main" and "fix/header" are on the remote.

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
  await expect(branchButton(page, "feature/login")).toBeEnabled();
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const branchButton = (page: Page, name: string) => button(page, `Branch: ${name}`);
const option = (page: Page, name: string | RegExp) => page.getByRole("option", { name });
const confirm = (page: Page) => page.getByRole("alertdialog");

/** Switches to main, which is on the remote. */
async function switchToMain(page: Page) {
  await branchButton(page, "feature/login").click();
  await option(page, /main/).click();
  await confirm(page).getByRole("button", { name: "Switch" }).click();
  await expect(branchButton(page, "main")).toBeEnabled();
}

test("confirms the first push, and only that one", async ({ page }) => {
  await openGit(page);
  await expect(page.getByText("Only on this computer")).toBeVisible();
  await expect(button(page, "Pull")).toBeDisabled();
  await button(page, "Push").click();
  await expect(confirm(page)).toContainText("feature/login on origin");
  await expect(confirm(page)).toContainText("https://example.com/web-app.git");
  await confirm(page).getByRole("button", { name: "Cancel" }).click();
  await expect(button(page, "Push")).toBeFocused();
  await expect(page.getByText("Only on this computer")).toBeVisible();

  await button(page, "Push").click();
  await confirm(page).getByRole("button", { name: "Push" }).click();
  await expect(page.getByText("Up to date with origin/feature/login")).toBeVisible();
  await expect(button(page, "Push")).toBeDisabled();

  await page.getByRole("textbox", { name: "Commit message" }).fill("Next");
  await page.getByRole("button", { name: /^Commit \d/ }).click();
  await expect(page.getByText("1 to push (origin/feature/login)")).toBeVisible();
  await button(page, "Push").click();
  await expect(page.getByText("Up to date with origin/feature/login")).toBeVisible();
});

test("fetches and pulls", async ({ page }) => {
  await openGit(page);
  await switchToMain(page);
  await expect(page.getByText("Up to date with origin/main")).toBeVisible();
  await button(page, "Fetch").click();
  await expect(page.getByText("2 to pull (origin/main)")).toBeVisible();
  await button(page, "Pull").click();
  await expect(page.getByText("Updated main")).toBeVisible();
  await expect(page.getByText("Up to date with origin/main")).toBeVisible();
});

test("shows progress, also after leaving the tab, and cancels", async ({ page }) => {
  await openGit(page, { gitSlow: "60000" });
  await button(page, "Fetch").click();
  await expect(page.getByText("Fetching…")).toBeVisible();
  await expect(page.getByRole("progressbar")).toBeVisible();
  // Only one action at a time.
  await expect(branchButton(page, "feature/login")).toBeDisabled();
  await expect(button(page, "Stage src/main.ts")).toBeDisabled();

  await page.getByRole("tab", { name: "Overview" }).click();
  await page.getByRole("tab", { name: "Git" }).click();
  await expect(page.getByText("Counting objects 10%")).toBeVisible();
  await button(page, "Cancel").click();
  await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
  await expect(button(page, "Fetch")).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("says that a cancelled push may have arrived", async ({ page }) => {
  await openGit(page, { gitSlow: "60000" });
  await button(page, "Push").click();
  await confirm(page).getByRole("button", { name: "Push" }).click();
  await expect(page.getByText("Pushing…")).toBeVisible();
  await button(page, "Cancel").click();
  await expect(page.getByRole("alert")).toContainText("Couldn't push. Cancelled.");
});

test("shows why a push failed, also after leaving the tab", async ({ page }) => {
  await openGit(page, { pushFails: "GIT_FAILED" });
  await button(page, "Push").click();
  await confirm(page).getByRole("button", { name: "Push" }).click();
  await expect(page.getByRole("alert")).toContainText("remote: not allowed");
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.getByRole("tab", { name: "Git" }).click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Couldn't push. The mock push failed.");
  await expect(alert.getByRole("button", { name: /terminal/i })).toBeVisible();
  await button(page, "Close the error").click();
  await expect(alert).toHaveCount(0);
});

test("lists the changes before switching, and keeps them", async ({ page }) => {
  await openGit(page);
  await branchButton(page, "feature/login").click();
  await option(page, /origin\/fix\/header/).click();
  const changes = confirm(page).getByRole("list", { name: "Uncommitted changes" });
  await expect(changes).toContainText("src/main.ts");
  await confirm(page).getByRole("button", { name: "Cancel" }).click();
  await expect(branchButton(page, "feature/login")).toBeFocused();

  await branchButton(page, "feature/login").click();
  await option(page, /origin\/fix\/header/).click();
  await confirm(page).getByRole("button", { name: "Switch" }).click();
  await expect(page.getByText("Switched to fix/header")).toBeVisible();
  await expect(branchButton(page, "fix/header")).toBeVisible();
  await expect(button(page, "Stage src/main.ts")).toBeVisible();
});

test("finds and creates branches with the keyboard", async ({ page }) => {
  await openGit(page);
  await branchButton(page, "feature/login").focus();
  await page.keyboard.press("Enter");
  const field = page.getByRole("combobox", { name: "Find or create a branch" });
  await expect(field).toBeFocused();
  // Only the local main is listed, because that's the one to switch to.
  await expect(page.getByRole("option")).toHaveCount(3);
  await page.keyboard.press("ArrowDown");
  await expect(option(page, /main/)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(branchButton(page, "feature/login")).toBeFocused();

  await page.keyboard.press("Enter");
  await field.fill("bad name");
  await expect(option(page, "Create bad name from the current commit")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText("Git doesn't allow this branch name.");

  await branchButton(page, "feature/login").click();
  await field.fill("fix/new");
  await page.keyboard.press("Enter");
  await expect(branchButton(page, "fix/new")).toBeVisible();
  await expect(page.getByText("Only on this computer")).toBeVisible();
});

test("limits a long list of branches", async ({ page }) => {
  await openGit(page, { gitRemote: "many" });
  await branchButton(page, "feature/login").click();
  await expect(page.getByRole("option")).toHaveCount(100);
  await expect(page.getByText("53 more. Type more of the name to find them.")).toBeVisible();
  await expect(page.getByText("500 older branches aren't listed.")).toBeVisible();
  await page.getByRole("combobox").fill("many/150");
  await expect(option(page, /^many\/150/)).toBeVisible();
});

test("hands off when both sides have new commits", async ({ page }) => {
  await openGit(page, { gitRemote: "diverged" });
  await switchToMain(page);
  await expect(page.getByText("Merge or rebase them in an editor or terminal.")).toBeVisible();
  const tab = page.getByRole("tabpanel", { name: "Git" });
  await expect(tab.getByRole("button", { name: /terminal/i })).toBeVisible();
  await expect(button(page, "Pull")).toBeDisabled();
  await expect(button(page, "Push")).toBeDisabled();
});

test("doesn't push to a branch with another name", async ({ page }) => {
  await openGit(page, { gitRemote: "name" });
  await expect(page.getByText("which has a different name. Use an editor")).toBeVisible();
  await expect(button(page, "Push")).toBeDisabled();
});

test("does nothing with the remote until the repository is trusted", async ({ page }) => {
  await openGit(page, { noTrust: "1" });
  await button(page, "Fetch").click();
  await expect(button(page, "Fetch")).toBeEnabled();
  await branchButton(page, "feature/login").click();
  await page.getByRole("combobox").fill("new");
  await page.keyboard.press("Enter");
  await expect(branchButton(page, "feature/login")).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("doesn't switch branches during a merge", async ({ page }) => {
  await page.goto("/onboarding");
  await page.evaluate(() => {
    localStorage.setItem("devlab.mock.gitState", "merge");
  });
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await page.getByRole("grid").getByText("web-app", { exact: true }).click();
  await page.getByRole("tab", { name: "Git" }).click();
  await expect(button(page, "Fetch")).toBeEnabled();
  await expect(branchButton(page, "feature/login")).toBeDisabled();
});

/** Every button, field and list is inside the dialog. */
async function expectToFit(dialog: Locator) {
  await expect(dialog).toBeVisible();
  await expect(async () => {
    const edge = await dialog.boundingBox();
    const parts = await dialog.locator("button, input, ul, [role=listbox]").all();
    expect(parts.length).toBeGreaterThan(0);
    for (const part of parts) {
      const box = await part.boundingBox();
      if (!edge || !box) throw new Error("Not visible");
      expect(box.x).toBeGreaterThanOrEqual(edge.x);
      expect(box.x + box.width).toBeLessThanOrEqual(edge.x + edge.width);
    }
  }).toPass({ timeout: 3000 }); // it opens with an animation
}

test("long names and addresses stay inside dialogs", async ({ page }) => {
  await openGit(page, { gitRemote: "long" });
  const name = "x".repeat(150);
  await branchButton(page, "feature/login").click();
  await page.getByRole("combobox").fill(name);
  await expectToFit(page.getByRole("dialog"));
  await page.keyboard.press("Enter");
  await expect(branchButton(page, name)).toBeEnabled();
  await button(page, "Push").click();
  await expectToFit(confirm(page));
  // The address wraps, so all of it can be read.
  const address = confirm(page).getByText("web-app.git");
  expect((await address.boundingBox())?.height).toBeGreaterThan(40); // several lines
  await confirm(page).getByRole("button", { name: "Push" }).click();
  await expect(button(page, "Push")).toBeDisabled();

  // A dialog that isn't a confirmation.
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await page.getByRole("button", { name: "Actions for web-app" }).click();
  await page.getByRole("menuitem", { name: "Add tag…" }).click();
  const dialog = page.getByRole("dialog");
  const projects = dialog.getByRole("list", { name: "Projects to tag" });
  await expect(projects).toBeVisible();
  await page.evaluate(
    `document.querySelector('[aria-label="Projects to tag"] li').textContent = "y".repeat(300)`,
  );
  await expectToFit(dialog);
});
