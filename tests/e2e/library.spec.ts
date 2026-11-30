import { expect, test, type Page } from "@playwright/test";

// Mock backend (src/lib/ipc/mockContext.ts): "web-app" has four AI context files, and "api"
// has one.

async function openLibrary(page: Page, switches: Record<string, string> = {}) {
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
  await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
}

const list = (page: Page) => page.getByRole("grid", { name: "AI context files" });
const row = (page: Page, text: string) => list(page).getByRole("row").filter({ hasText: text });
const preview = (page: Page) => page.getByRole("region", { name: "Preview" });
const count = (page: Page) => expect.poll(() => list(page).getAttribute("aria-rowcount"));

test("finds AI context files and shows them safely", async ({ page }) => {
  await openLibrary(page);
  await expect(page.getByText("5 AI context files in 2 projects")).toBeVisible();
  await count(page).toBe("5");

  await row(page, "CLAUDE.md").click();
  await expect(preview(page).getByRole("heading", { name: "Rules for the web app" })).toBeVisible();
  await row(page, "review.md").click();
  await expect(preview(page).getByRole("heading", { name: "Review agent" })).toBeVisible();
  expect(await page.evaluate("window.pwned")).toBeUndefined();

  // From a link, and with the button.
  await row(page, "CLAUDE.md").click();
  await preview(page).getByRole("button", { name: "the guide" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "web-app" })).toBeVisible();
  await expect(page).toHaveURL(/tab=files/);
  await page.goBack();
  await row(page, "AGENTS.md").click();
  await preview(page).getByRole("button", { name: "Open in Files" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "api", exact: true })).toBeVisible();
});

test("only reads MCP settings when asked, each time", async ({ page }) => {
  await openLibrary(page);
  await row(page, ".mcp.json").click();
  await expect(preview(page).getByText("This file can contain keys")).toBeVisible();
  await expect(page.getByText("mock-key-123")).toHaveCount(0);
  await preview(page).getByRole("button", { name: "Show" }).click();
  await expect(preview(page)).toContainText("mock-key-123");

  await row(page, "CLAUDE.md").click();
  await expect(preview(page).getByRole("heading", { name: "Rules for the web app" })).toBeVisible();
  await row(page, ".mcp.json").click();
  await expect(preview(page).getByText("This file can contain keys")).toBeVisible();
  await expect(page.getByText("mock-key-123")).toHaveCount(0);
});

test("searches and filters by type", async ({ page }) => {
  await openLibrary(page);
  const search = page.getByRole("searchbox", { name: "Search the files" });
  await search.fill("API agents");
  await count(page).toBe("1");
  await expect(row(page, "AGENTS.md")).toBeVisible();
  await search.fill("nothing like this");
  await expect(page.getByText("Nothing matches")).toBeVisible();
  await search.fill("");

  await page.getByRole("combobox", { name: "Type" }).click();
  await expect(page.getByRole("option", { name: "Other" })).toHaveCount(0);
  await page.getByRole("option", { name: "Rules (2)" }).click();
  await count(page).toBe("2");
});

test("works with the keyboard, also in a long list", async ({ page }) => {
  await openLibrary(page, { contextMany: "5000" });
  await count(page).toBe("5005");
  expect(await list(page).getByRole("row").count()).toBeLessThan(60);
  await list(page).getByRole("row").first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, ".mcp.json")).toBeFocused();
  await page.keyboard.press("End");
  await expect(row(page, "spec-5000.md")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(row(page, "review.md")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(preview(page).getByRole("heading", { name: "Review agent" })).toBeVisible();
  await expect(row(page, "review.md")).toHaveAttribute("aria-selected", "true");
});

test("says what is missing, and tries again", async ({ page }) => {
  await openLibrary(page, { contextProblems: "1" });
  await expect(page.getByText("There may be more files in web-app")).toBeVisible();
  await expect(
    page.getByText("api couldn't be read: Couldn't read the project folder."),
  ).toBeVisible();
  await count(page).toBe("4");

  await page.evaluate(() => {
    localStorage.removeItem("devlab.mock.contextProblems");
  });
  await page.getByRole("button", { name: "Refresh" }).click();
  await count(page).toBe("5");
  await expect(page.getByText("couldn't be read")).toHaveCount(0);
});

test("explains an empty list, and opens from the command palette", async ({ page }) => {
  await openLibrary(page, { contextNone: "1" });
  await expect(page.getByText("No AI context files found")).toBeVisible();
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox", { name: "Search projects and commands" }).fill("library");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
});
