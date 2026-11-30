import { expect, test, type Page } from "@playwright/test";

// Mock backend (src/lib/ipc/mockGit.ts): 230 commits, where every tenth one is a merge.
// "Commit 230" is only on fix/header. The current branch starts at "Commit 229".

async function openHistory(page: Page, switches: Record<string, string> = {}) {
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
  await page.getByRole("radio", { name: "History" }).click();
}

const list = (page: Page) => page.getByRole("grid", { name: "Commits" });
const row = (page: Page, subject: string) =>
  list(page)
    .getByRole("row")
    .filter({ has: page.getByText(subject, { exact: true }) });
const details = (page: Page) => page.getByRole("region", { name: "Commit", exact: true });
const count = (page: Page) => list(page).getAttribute("aria-rowcount");

test("shows a commit, its files and their diffs", async ({ page }) => {
  await openHistory(page);
  await expect(row(page, "Commit 229")).toContainText("feature/login");
  await expect(row(page, "Commit 229")).toContainText("+2"); // more labels
  await expect(row(page, "Commit 229").locator('circle[r="3.5"]')).toHaveCount(1);

  await row(page, "Commit 229").click();
  await expect(details(page)).toContainText("Why it was needed.");
  await expect(details(page)).toContainText("Committed by Other <o@example.com>");
  await expect(page.getByRole("region", { name: "Diff of src/main.ts" })).toContainText("= 42");
  await details(page).getByRole("button", { name: "docs/renamed.md" }).click();
  await expect(
    page.getByRole("heading", { name: "docs/first.md → docs/renamed.md" }),
  ).toBeVisible();
  await details(page).getByRole("button", { name: "src/long.ts" }).click();
  await expect(page.getByText("Only its beginning is shown.")).toBeVisible();
  await details(page).getByRole("button", { name: "logo.png" }).click();
  await expect(page.getByText("Not a text file")).toBeVisible();

  // Parents can be opened too. A merge has two.
  await row(page, "Commit 220").click();
  await expect(details(page).getByRole("button", { name: /^Show the parent/ })).toHaveCount(2);
  await details(page)
    .getByRole("button", { name: /^Show the parent/ })
    .first()
    .click();
  await expect(details(page).getByRole("heading", { name: "Commit 219" })).toBeVisible();
  await expect(row(page, "Commit 219")).toHaveAttribute("aria-selected", "true");
});

test("shows the current branch or all of them", async ({ page }) => {
  await openHistory(page);
  await expect(row(page, "Commit 229")).toBeVisible();
  await expect(row(page, "Commit 230")).toHaveCount(0);
  await page.getByRole("radio", { name: "All branches" }).click();
  await expect(row(page, "Commit 230")).toContainText("fix/header");
});

test("loads more commits, also after an error", async ({ page }) => {
  await openHistory(page, { historyFails: "1" });
  await expect(row(page, "Commit 229")).toBeVisible();
  expect(await count(page)).toBe("100");
  expect(await list(page).getByRole("row").count()).toBeLessThan(60);
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(page.getByText("Couldn't load more commits")).toBeVisible({ timeout: 15_000 });
  await expect(row(page, "Commit 229")).toBeAttached();

  await page.evaluate(() => {
    localStorage.removeItem("devlab.mock.historyFails");
  });
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => count(page)).toBe("200");
  await page.getByRole("button", { name: "Load more" }).click();
  await expect.poll(() => count(page)).toBe("229");
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);

  // Refreshing doesn't throw away what was loaded.
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect.poll(() => count(page)).toBe("229");
});

test("works with the keyboard", async ({ page }) => {
  await openHistory(page);
  await row(page, "Commit 229").focus();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, "Commit 228")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(details(page).getByRole("heading", { name: "Commit 228" })).toBeVisible();
  await page.keyboard.press("End");
  await expect(row(page, "Commit 130")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(row(page, "Commit 229")).toBeFocused();
  // Only the active row's button can be reached with Tab.
  await page.keyboard.press("Tab");
  await expect(row(page, "Commit 229").getByRole("button", { name: /^Copy/ })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(list(page).locator(":focus")).toHaveCount(0);
});

test("copies the full hash with the first click", async ({ page }) => {
  await page.addInitScript(
    "navigator.clipboard.writeText = (text) => { window.copied = text; return Promise.resolve(); }",
  );
  await openHistory(page);
  await row(page, "Commit 225").getByRole("button", { name: /^Copy/ }).click();
  expect(await page.evaluate("window.copied")).toMatch(/^[0-9a-f]{40}$/);
  await expect(details(page)).toHaveCount(0);
});

test("is part of the address, and says if there are no commits", async ({ page }) => {
  await openHistory(page, { history: "0" });
  await expect(page.getByText("No commits yet")).toBeVisible();
  await expect(page).toHaveURL(/view=history/);
  await page.goBack();
  await expect(page.getByRole("radio", { name: "Changes", exact: true })).toBeChecked();
  await expect(page.getByRole("form", { name: "Commit" })).toBeVisible();
});

test("labels leave room in a small window, and the details list all of them", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 });
  await openHistory(page);
  const cells = row(page, "Commit 229").getByRole("gridcell");
  await expect(row(page, "Commit 229")).toContainText("feature/login");
  let end = 0;
  for (const cell of await cells.filter({ visible: true }).all()) {
    // Everything in the cell, also if it's wider than the cell itself.
    for (const part of [cell, ...(await cell.locator("> *").all())]) {
      const box = await part.boundingBox();
      expect(box?.x).toBeGreaterThanOrEqual(end);
    }
    const boxes = await Promise.all(
      [cell, ...(await cell.locator("> *").all())].map((part) => part.boundingBox()),
    );
    end = Math.max(...boxes.map((box) => (box ? box.x + box.width : 0)));
  }
  const subject = await row(page, "Commit 229").getByText("Commit 229").boundingBox();
  expect(subject?.width).toBeGreaterThan(50);

  await row(page, "Commit 229").click();
  const labels = page.getByRole("list", { name: "Branches and tags" });
  await expect(labels.getByRole("listitem")).toHaveText(["feature/login", "origin/main", "v1.1"]);
});
