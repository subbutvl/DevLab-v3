import { expect, test, type Page } from "@playwright/test";

// Searching, filtering and sorting on the Health page, opening a project or its folder, and
// keeping the scroll position when one project is measured (SPEC-phase-7.md §6).

async function importProjects(page: Page, folders: 1 | 2) {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Get started" }).click();
  for (let i = 0; i < folders; i++) await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: /^Scan \d+ folders?$/ }).click();
  // Two folders make a thousand projects, which takes a while when the machine is busy.
  const timeout = folders === 2 ? 30_000 : 5_000;
  await page.getByRole("button", { name: /^Import [\d,]+ projects$/ }).click({ timeout });
  await expect(
    page.getByRole("grid", { name: "Projects" }).getByText("web-app", { exact: true }),
  ).toBeVisible({ timeout });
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

/** What the tests use of an element in the page; the tests have no DOM types. */
interface InPage {
  scrollTop: number;
  getBoundingClientRect(): { top: number; bottom: number };
  getAttribute(name: string): string | null;
  querySelectorAll(selector: string): Iterable<InPage>;
}

const table = (page: Page) => page.getByRole("table", { name: "Disk size of each project" });
const links = (page: Page) => table(page).locator("tbody th a");
const launches = (page: Page) =>
  page.evaluate(() => sessionStorage.getItem("devlab.mock.launches") ?? "[]");

test("sorts by a column, searches and filters", async ({ page }) => {
  await importProjects(page, 1);
  await page.getByRole("button", { name: "Measure api" }).click();
  await expect(page.getByText("Measured 1 project", { exact: true })).toBeVisible();
  // By size, the measured one first.
  await expect(links(page)).toHaveText(["api", "web-app"]);

  await page.getByRole("button", { name: "Project", exact: true }).click();
  await expect(page.getByRole("columnheader", { name: "Project" })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await expect(links(page)).toHaveText(["api", "web-app"]);
  await page.getByRole("button", { name: "Project", exact: true }).click();
  await expect(page.getByRole("columnheader", { name: "Project" })).toHaveAttribute(
    "aria-sort",
    "descending",
  );
  // A project without a size stays last either way.
  await expect(links(page)).toHaveText(["api", "web-app"]);

  await page.getByRole("searchbox", { name: "Search projects" }).fill("WEB");
  await expect(links(page)).toHaveText(["web-app"]);
  await expect(page.getByText("1 of 2 projects")).toBeVisible();
  await page.getByRole("searchbox", { name: "Search projects" }).fill("");

  await page.getByRole("combobox", { name: "Show" }).click();
  await page.getByRole("option", { name: "Not measured" }).click();
  await expect(links(page)).toHaveText(["web-app"]);
  await page.getByRole("combobox", { name: "Show" }).click();
  await page.getByRole("option", { name: "Incomplete" }).click();
  await expect(page.getByText("No projects match.")).toBeVisible();
});

test("opens a project, its folder, and a build folder", async ({ page }) => {
  await importProjects(page, 1);
  await page.getByRole("button", { name: "Show the folder of web-app" }).click();
  await expect.poll(() => launches(page)).toContain("reveal /mock/projects/web-app");

  await page.getByRole("radio", { name: "Cleanup" }).check();
  await page.getByRole("checkbox", { name: "Active" }).check();
  await page.getByRole("button", { name: "Measure it" }).click();
  await page.getByRole("button", { name: "Show web-app/node_modules" }).click();
  await expect.poll(() => launches(page)).toContain("reveal /mock/projects/web-app/node_modules");
  await page.getByRole("searchbox", { name: "Search build folders" }).fill("dist");
  await expect(
    page.getByRole("table", { name: "Build folders that can be cleaned up" }).locator("tbody tr"),
  ).toHaveCount(1);

  await page.getByRole("radio", { name: "Disk" }).check();
  await table(page).getByRole("link", { name: "web-app" }).click();
  await expect(page.getByRole("heading", { name: "web-app", level: 1 })).toBeVisible();
});

test("keeps the scroll position when one project is measured", async ({ page }) => {
  test.slow();
  await importProjects(page, 2);
  const scroller = table(page).locator(
    "xpath=ancestor::div[contains(@class,'overflow-y-auto')][1]",
  );
  await scroller.evaluate((element: InPage) => {
    element.scrollTop = 8000;
  });
  // A Measure button on screen, as the user would click it.
  const label = await scroller.evaluate((element: InPage) => {
    const area = element.getBoundingClientRect();
    const buttons = [...element.querySelectorAll("button[aria-label^='Measure project-']")];
    const onScreen = buttons.find((button) => {
      const box = button.getBoundingClientRect();
      return box.top > area.top + 60 && box.bottom < area.bottom;
    });
    return onScreen?.getAttribute("aria-label") ?? "";
  });
  expect(label).not.toBe("");
  await page.getByRole("button", { name: label, exact: true }).click();
  await expect(page.getByText("Measured 1 project", { exact: true })).toBeVisible();
  expect(await scroller.evaluate((element: InPage) => element.scrollTop)).toBe(8000);
});
