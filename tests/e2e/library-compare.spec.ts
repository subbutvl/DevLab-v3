import { expect, test, type Page } from "@playwright/test";

// Mock backend (src/lib/ipc/mockContext.ts): with "contextCompare", there are five more
// rules. Four of them are identical or similar to "base.mdc", which counts as one of them.

async function openCompare(page: Page, switches: Record<string, string> = {}) {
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
  await page.getByRole("link", { name: "Library" }).click();
  await page.getByRole("radio", { name: "Compare" }).click();
}

const list = (page: Page) => page.getByRole("grid", { name: "Similar files" });
const row = (page: Page, text: string) => list(page).getByRole("row").filter({ hasText: text });
const comparison = (page: Page) => page.getByRole("region", { name: "Comparison" });

test("groups identical and similar files, and compares them", async ({ page }) => {
  await openCompare(page, { contextCompare: "1" });
  await expect(page.getByText("1 group of identical or similar files.")).toBeVisible();
  await expect(page.getByText("Not compared: 1 with MCP settings")).toBeVisible();
  await expect(list(page).getByRole("row").first()).toContainText("4 files, 3 versions");
  await expect(row(page, "base.mdc").last()).toContainText("Main version");
  await expect(row(page, "copy.mdc")).toContainText("Same as main");
  await expect(row(page, "more.mdc")).toContainText("95% the same");
  await expect(row(page, "near.mdc")).toContainText("85% the same");
  await expect(row(page, "other.mdc")).toHaveCount(0);

  await row(page, "near.mdc").click();
  await expect(comparison(page)).toContainText("3 lines different.");
  await expect(comparison(page)).toContainText("- Rule number 1");
  await row(page, "copy.mdc").click();
  await expect(comparison(page)).toContainText("These files have the same content.");
  // The main version has nothing to compare it with, so it's shown.
  await row(page, "base.mdc").last().click();
  await expect(page.getByRole("region", { name: "Preview" })).toContainText("- Rule number 20");
});

test("keeps a file on the left", async ({ page }) => {
  await openCompare(page, { contextCompare: "1" });
  await row(page, "near.mdc").click();
  await page.getByRole("button", { name: "Keep this file on the left" }).click();
  await expect(page.getByRole("region", { name: "Preview" })).toContainText("near.mdc");
  await row(page, "more.mdc").click();
  await expect(comparison(page).getByRole("region")).toHaveAccessibleName(
    "api: .cursor/rules/near.mdc and api: .cursor/rules/more.mdc",
  );
  await expect(comparison(page)).toContainText("4 lines different.");

  await page.getByRole("button", { name: "Show the main version on the left" }).click();
  await expect(comparison(page).getByRole("region")).toHaveAccessibleName(
    "web-app: .cursor/rules/base.mdc and api: .cursor/rules/more.mdc",
  );
});

test("never reads MCP settings to compare them", async ({ page }) => {
  // Every command that the page sends, with its arguments.
  await page.addInitScript(`
    window.opened = [];
    const timer = setInterval(() => {
      const internals = window.__TAURI_INTERNALS__;
      if (!internals || !internals.invoke || internals.watched) return;
      const invoke = internals.invoke;
      internals.watched = true;
      internals.invoke = (command, args, options) => {
        if (args && args.file) window.opened.push(command + " " + args.file);
        return invoke(command, args, options);
      };
      clearInterval(timer);
    }, 1);
  `);
  await openCompare(page, { contextCompare: "1" });
  await expect(list(page)).toBeVisible();
  const opened = JSON.stringify(await page.evaluate("window.opened"));
  expect(opened).toContain("files_open CLAUDE.md"); // so it did record something
  expect(opened).not.toContain("mcp");
});

test("works with the keyboard and skips the headings", async ({ page }) => {
  await openCompare(page, { contextMany: "5000" });
  await expect(page.getByText("50 groups of identical or similar files.")).toBeVisible({
    timeout: 20_000,
  });
  expect(await list(page).getByRole("row").count()).toBeLessThan(60);
  const rows = list(page).getByRole("row");
  await list(page).locator('[tabindex="0"]').focus();
  await expect(rows.nth(1)).toBeFocused(); // after the heading
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowUp");
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(comparison(page)).toContainText("1 line different.");
  await page.keyboard.press("End");
  await expect(list(page).locator(":focus")).toHaveAttribute("aria-rowindex", "5050");
});

test("is part of the address, and compares again after a refresh", async ({ page }) => {
  await openCompare(page);
  await expect(page.getByText("Nothing to compare")).toBeVisible();
  await expect(page).toHaveURL(/view=compare/);
  await page.evaluate(() => {
    localStorage.setItem("devlab.mock.contextCompare", "1");
  });
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(row(page, "near.mdc")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("radio", { name: "Found files" })).toBeChecked();
  await expect(page.getByRole("grid", { name: "AI context files" })).toBeVisible();
});

test("says which files couldn't be read", async ({ page }) => {
  await openCompare(page, { contextCompare: "1" });
  await row(page, "near.mdc").click();
  await expect(comparison(page)).toContainText("3 lines different.");
  // Found by the search, but gone by the time it is read.
  await page.evaluate(() => {
    const change = { file: "CLAUDE.md" };
    localStorage.setItem("devlab.mock.externalChange", JSON.stringify(change));
  });
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByText("1 that couldn't be read")).toBeVisible();
});
