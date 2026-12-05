import { expect, test, type Page } from "@playwright/test";

// The Health page's disk sizes (SPEC-phase-7.md §4), with the mocked measuring
// (src/lib/ipc/mockHealth.ts): sizes come from the paths, so they're always the same.

async function openHealth(page: Page, setup?: Record<string, string>) {
  await page.goto("/onboarding");
  await expect(page.getByRole("button", { name: "Get started" })).toBeVisible();
  if (setup) {
    await page.evaluate((values) => {
      for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
    }, setup);
  }
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  // The import ends on the projects page, so wait for it before leaving it.
  await expect(
    page.getByRole("grid", { name: "Projects" }).getByText("web-app", { exact: true }),
  ).toBeVisible();
  // Right after the import a click can get lost while the app settles, so click again.
  await expect(async () => {
    await page.getByRole("link", { name: "Health" }).click();
    await expect(page.getByRole("heading", { name: "Health", level: 1 })).toBeVisible({
      timeout: 2_000,
    });
  }).toPass();
  // The page opens on Triage.
  await page.getByRole("radio", { name: "Disk" }).check();
}

const table = (page: Page) => page.getByRole("table", { name: "Disk size of each project" });
const rows = (page: Page) => table(page).getByRole("row");

test("measures every project, the largest first, and changes nothing", async ({ page }) => {
  await openHealth(page);
  // Nothing is measured before a click.
  await expect(rows(page)).toHaveCount(3);
  await expect(table(page)).toContainText("Not yet");
  await page.getByRole("button", { name: "Measure all" }).click();
  await expect(page.getByText(/Measured 2 projects/)).toBeVisible();
  await expect(table(page)).not.toContainText("Not yet");

  const sizes = await rows(page).locator("td:nth-child(2)").allInnerTexts();
  const units: Record<string, number> = { MB: 1, GB: 1024 };
  const mb = sizes.map((text) => {
    const [number = "", unit = ""] = text.split(" ");
    return Number(number) * (units[unit] ?? Number.NaN);
  });
  expect(mb).toHaveLength(2);
  expect(mb.every((size) => size > 0)).toBe(true);
  expect(mb[0]).toBeGreaterThanOrEqual(mb[1] ?? 0);
  await expect(page.getByRole("banner").or(page.locator("header")).first()).toContainText(
    /B in 2 measured projects · .* in build folders/,
  );

  // The sizes are stored: they're still there on the next visit.
  await page.getByRole("link", { name: "Projects" }).click();
  await page.getByRole("link", { name: "Health" }).click();
  await page.getByRole("radio", { name: "Disk" }).check();
  await expect(table(page)).not.toContainText("Not yet");
});

test("measures one project, and says which one can't be measured", async ({ page }) => {
  await openHealth(page, { "devlab.mock.healthFails": "/mock/projects/api" });
  await page.getByRole("button", { name: "Measure all" }).click();
  const problem = page.getByRole("alert").filter({ hasText: "These couldn't be measured" });
  await expect(problem).toContainText("api: The project's folder is gone.");
  await expect(page.getByText("Measured 1 project. Some couldn't be measured.")).toBeVisible();

  const web = rows(page).filter({ hasText: "web-app" });
  await web.getByRole("button", { name: "Measure web-app" }).click();
  await expect(page.getByText("Measured 1 project", { exact: true })).toBeVisible();
});

test("can be cancelled, and keeps what it had before", async ({ page }) => {
  await openHealth(page, { "devlab.mock.healthSlow": "1500" });
  await page.getByRole("button", { name: "Measure all" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Measuring…" })).toBeVisible();
  // Measuring again isn't possible while it runs.
  await expect(
    rows(page)
      .first()
      .getByRole("button", { name: /^Measure / }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Measure / }).first()).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText(/before it was cancelled/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Measure all" })).toBeVisible();
});
