import { expect, test } from "@playwright/test";

test("opens on the projects page inside the shell", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.getByRole("heading", { level: 1, name: "Projects" })).toBeVisible();
  await expect(page.getByText("No projects yet")).toBeVisible();
  await expect(page.getByRole("link", { name: "Library (Phase 3)" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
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
