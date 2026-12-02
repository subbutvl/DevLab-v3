import { expect, test, type Page } from "@playwright/test";

// The user's own presets (SPEC-phase-5.md §5.6), with the mock catalog: "Styled web" is
// Mock web with Mock CSS, and "Mock paint" follows the rules, but wasn't tested.

async function openForm(page: Page) {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await page.getByRole("button", { name: "New project…" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
}

const card = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const chosen = (page: Page) =>
  page.getByRole("region", { name: "Your choices" }).getByRole("listitem");
const save = (page: Page) => card(page, "Save as preset…");
const own = (page: Page) => page.getByRole("group", { name: "Your presets" });

test("saves the chosen stack, and chooses it again", async ({ page }) => {
  await openForm(page);
  // Nothing to save yet, and no presets of the user's own.
  await expect(save(page)).toBeHidden();
  await expect(own(page)).toBeHidden();

  // Only a combination that can be created.
  await card(page, "Mock web").click();
  await card(page, "Mock paint").click();
  await expect(save(page)).toHaveAttribute("aria-disabled", "true");
  await save(page).click({ force: true });
  await expect(page.getByRole("dialog")).toBeHidden();

  // With a valid name, the form could be submitted too.
  await page.getByLabel("Name", { exact: true }).fill("my-app");
  await card(page, "Styled web").click();
  await expect(save(page)).toHaveAttribute("aria-disabled", "false");
  await save(page).click();
  const dialog = page.getByRole("dialog", { name: "Save as preset" });
  await expect(dialog.getByRole("list", { name: "Choices in the preset" })).toHaveText(
    /Mock web.*Mock CSS/,
  );
  await dialog.getByRole("button", { name: "Save preset" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Enter a name.");
  await dialog.getByLabel("Name").fill("  My web  ");
  await dialog.getByRole("button", { name: "Save preset" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Saved the preset "My web"')).toBeVisible();
  // Saving doesn't also start creating the project, which is in the same form.
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await expect(card(page, "Continue…")).toBeVisible();

  const mine = own(page).getByRole("button", { name: "My web", exact: true });
  await expect(mine).toHaveAttribute("aria-pressed", "true");
  // The name and other fields aren't part of it.
  await card(page, "Mock API").click();
  await expect(mine).toHaveAttribute("aria-pressed", "false");
  await mine.click();
  await expect(chosen(page)).toHaveText(["Mock web", "Mock CSS"]);

  // A name can only be used once, in any case.
  await save(page).click();
  await dialog.getByLabel("Name").fill("MY WEB");
  await dialog.getByRole("button", { name: "Save preset" }).click();
  await expect(dialog.getByRole("alert")).toHaveText('A preset named "MY WEB" already exists.');
  await dialog.getByRole("button", { name: "Cancel" }).click();
  // Only the first one, and its delete button.
  await expect(own(page).getByRole("button")).toHaveCount(2);
});

test("deletes a preset only after asking, and keeps the choices", async ({ page }) => {
  await openForm(page);
  await card(page, "Styled web").click();
  await save(page).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Old stack");
  await page.getByRole("dialog").getByRole("button", { name: "Save preset" }).click();
  await expect(own(page).getByRole("button", { name: "Old stack", exact: true })).toBeVisible();

  await own(page).getByRole("button", { name: "Delete the preset Old stack" }).click();
  const question = page.getByRole("alertdialog", { name: 'Delete the preset "Old stack"?' });
  await expect(question).toContainText("Only the preset is deleted.");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(own(page).getByRole("button", { name: "Old stack", exact: true })).toBeVisible();

  await own(page).getByRole("button", { name: "Delete the preset Old stack" }).click();
  await question.getByRole("button", { name: "Delete preset" }).click();
  await expect(page.getByText('Deleted the preset "Old stack"')).toBeVisible();
  await expect(own(page)).toBeHidden();
  await expect(chosen(page)).toHaveText(["Mock web", "Mock CSS"]);
});
