import { expect, test, type Page } from "@playwright/test";

// The Triage view of the Health page (SPEC-phase-7.md §7). Mock backend: "web-app" was
// changed 2 hours ago and has 2 commits only here and 3 uncommitted files; "api" isn't a
// repository. The second folder's "project-N" was last committed N + 10 days ago; every
// fourth has no remote, every fifth from 1 has 3 commits only here, and every seventh from
// 3 has a stash.

async function openHealth(page: Page, folders: 1 | 2) {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Get started" }).click();
  for (let i = 0; i < folders; i++) await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: /^Scan \d+ folders?$/ }).click();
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
}

const table = (page: Page) => page.getByRole("table", { name: "Projects by bucket" });
const row = (page: Page, name: string) =>
  table(page)
    .getByRole("row")
    .filter({ has: page.getByRole("link", { name, exact: true }) });
const bucket = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Buckets" })
    .getByRole("button", { name: new RegExp(`^${name}`) });
const search = (page: Page) => page.getByRole("searchbox", { name: "Search projects" });

test("opens on Triage, and says what exists only here", async ({ page }) => {
  await openHealth(page, 1);
  await expect(page.getByRole("radio", { name: "Triage" })).toBeChecked();
  // Both were worked on lately, so both are active, with what's normal while working.
  await expect(bucket(page, "Active")).toContainText("2");
  await expect(bucket(page, "At risk")).toContainText("0");
  const web = row(page, "web-app");
  await expect(web).toContainText("Active");
  await expect(web).toContainText("2 commits only here");
  await expect(web).toContainText("3 uncommitted files");
  await expect(web.getByRole("cell", { name: "55", exact: true })).toBeVisible();
  await expect(row(page, "api")).toContainText("Not in git");

  await row(page, "api").getByRole("link", { name: "api" }).click();
  await expect(page.getByRole("heading", { name: "api", level: 1 })).toBeVisible();
});

test("sorts projects into buckets, filters by them, searches and sorts", async ({ page }) => {
  test.slow();
  await openHealth(page, 2);

  await search(page).fill("project-0170");
  await expect(row(page, "project-0170")).toContainText("Safe to archive");
  await expect(row(page, "project-0170")).toContainText("Nothing");
  await search(page).fill("project-0171");
  const risky = row(page, "project-0171");
  await expect(risky).toContainText("At risk");
  await expect(risky).toContainText("3 commits only here");
  await expect(risky).toContainText("1 stash");
  await expect(risky.getByRole("cell", { name: "65", exact: true })).toBeVisible();
  await search(page).fill("project-0022");
  await expect(row(page, "project-0022")).toContainText("Dormant");

  await search(page).fill("project-017");
  await bucket(page, "Safe to archive").click();
  await expect(bucket(page, "Safe to archive")).toHaveAttribute("aria-pressed", "true");
  const links = table(page).locator("tbody th a");
  await expect(links).toHaveText([
    "project-0170",
    "project-0173",
    "project-0174",
    "project-0175",
    "project-0177",
    "project-0179",
  ]);
  await expect(page.getByText("6 of ")).toBeVisible();

  // More than one bucket at a time; the lowest score first.
  await bucket(page, "At risk").click();
  // No remote and commits only here: 50.
  await expect(links.first()).toHaveText("project-0176");
  await page.getByRole("button", { name: "Score", exact: true }).click();
  await expect(page.getByRole("columnheader", { name: "Score" })).toHaveAttribute(
    "aria-sort",
    "descending",
  );
  await expect(links.first()).toHaveText("project-0170");

  await bucket(page, "At risk").click();
  await bucket(page, "Safe to archive").click();
  await search(page).fill("nothing like this");
  await expect(page.getByText("No projects match.")).toBeVisible();
});
