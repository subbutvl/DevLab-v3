import { expect, test, type Page } from "@playwright/test";

// Mock backend (src/lib/ipc/mock.ts): "tools" in localStorage changes what is found.

async function openTools(page: Page, mode = "") {
  await page.goto("/onboarding");
  // Leaving before it has loaded would stop its scripts.
  await expect(page.getByRole("button", { name: "Get started" })).toBeVisible();
  await page.evaluate((value) => {
    if (value !== "") localStorage.setItem("devlab.mock.tools", value);
  }, mode);
  await page.goto("/settings/new-projects");
}

const tools = (page: Page) => page.getByRole("list", { name: "Tools" });
const tool = (page: Page, name: string) =>
  tools(page).getByRole("listitem").filter({ hasText: name });

test("shows which tools were found, and checks again", async ({ page }) => {
  await openTools(page);
  await expect(page.getByRole("heading", { name: "Tools for new projects" })).toBeVisible();
  await expect(tools(page).getByRole("listitem")).toHaveCount(5);
  await expect(tool(page, "Node.js")).toContainText("26.7.0");
  await expect(tool(page, "Node.js")).toContainText("Found");
  await expect(tool(page, ".NET SDK")).toContainText("Can't be used");
  await expect(tool(page, ".NET SDK")).toContainText("It may only have a runtime");
  await expect(tool(page, "Rust (Cargo)")).toContainText("Not found");
  await expect(page.getByText("Not installed")).toHaveCount(0);

  await page.evaluate(() => {
    localStorage.setItem("devlab.mock.tools", "all");
  });
  const again = page.getByRole("button", { name: "Check again" });
  await again.focus();
  await page.keyboard.press("Enter");
  await expect(tool(page, ".NET SDK")).toContainText("10.0.100");
  await expect(tool(page, "Rust (Cargo)")).toContainText("Found");
  await expect(again).toBeFocused();
});

test("says if it can't look for them, and tries again", async ({ page }) => {
  await openTools(page, "fails");
  await expect(page.getByText("Couldn't look for the tools")).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem("devlab.mock.tools", "all");
  });
  await page.getByRole("button", { name: /retry|try again/i }).click();
  await expect(tools(page).getByRole("listitem")).toHaveCount(5);
});

test("long paths stay inside the smallest window", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 });
  await openTools(page, "long");
  const status = tool(page, "Node.js").getByText("Found", { exact: true });
  await expect(status).toBeVisible();
  const box = await status.boundingBox();
  expect((box?.x ?? 0) + (box?.width ?? Infinity)).toBeLessThanOrEqual(960);
});
