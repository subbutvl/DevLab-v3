import { expect, test } from "@playwright/test";

test("shows the projects page inside the shell", async ({ page }) => {
  await page.goto("/projects");

  await expect(page.getByRole("heading", { level: 1, name: "All projects" })).toBeVisible();
  await expect(page.getByText("No projects yet")).toBeVisible();
  await page.getByRole("link", { name: "Library" }).click();
  await expect(page.getByText("No AI context files found")).toBeVisible();
  await expect(page.getByText("Import projects first.")).toBeVisible();
});

test("returns the focus when dialogs close", async ({ page }) => {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  const menu = page.getByRole("button", { name: "Actions for api" });

  // Opened by a menu item, which is gone when the dialog closes.
  for (const [name, close] of [
    ["Open with…", "Escape"],
    ["Remove from DevLab…", "Cancel"],
  ] as const) {
    await menu.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name }).click();
    if (close === "Escape") await page.keyboard.press("Escape");
    else await page.getByRole("button", { name: close }).click();
    await expect(menu).toBeFocused();
  }

  // A clicked button, which WebKit on macOS doesn't focus. Its tooltip stays closed, so it
  // can't cover anything, but normal focus still opens it. (Not with Tab: on macOS, it can
  // skip buttons.)
  const search = page.getByRole("searchbox");
  const add = page.getByRole("button", { name: "New workspace" });
  await add.click();
  await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(add).toBeFocused();
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await search.focus();
  await add.focus();
  await expect(page.getByRole("tooltip")).toHaveText("New workspace");

  // Opened by a shortcut. For a few milliseconds after the palette opens, a tooltip that is
  // still closing would get Escape, so wait until it's gone.
  await search.focus();
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("combobox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();

  // The palette opens another dialog, which keeps the focus until it closes.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("new workspace");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
});

test("switches to dark theme from settings and remembers it", async ({ page }) => {
  await page.goto("/settings/general");

  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);

  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
});

test("shows the mocked version on the About page", async ({ page }) => {
  await page.goto("/settings/about");
  await expect(page.getByText("0.1.0-mock")).toBeVisible();
});

test("forces the sidebar to icons on narrow windows", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.goto("/projects");

  await expect(page.getByRole("link", { name: "Projects", exact: true })).toBeVisible();
  await expect(page.getByText("Workspaces")).toBeHidden();
  await expect(page.getByRole("button", { name: /collapse sidebar|expand sidebar/i })).toHaveCount(
    0,
  );
});
