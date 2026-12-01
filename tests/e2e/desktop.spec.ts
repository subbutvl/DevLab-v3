import { expect, test, type Page } from "@playwright/test";

// Mock backend (src/lib/ipc/mockDesktop.ts). Tests send the events that Rust would send.

async function openDashboard(page: Page, switches: Record<string, string> = {}) {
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
  await expect(page.getByRole("grid").getByText("web-app", { exact: true })).toBeVisible();
}

const openProject = (page: Page, name: string) =>
  page.getByRole("grid").getByText(name, { exact: true }).click();

const send = (page: Page, event: string, payload: string) =>
  page.evaluate(
    `window.dispatchEvent(new CustomEvent("devlab-mock-event", { detail: ${JSON.stringify([event, payload])} }))`,
  );

const stored = (page: Page, key: string) =>
  page.evaluate((name) => sessionStorage.getItem(`devlab.mock.${name}`), key);

const watched = (page: Page) => expect.poll(() => stored(page, "watching"));

async function openGeneral(page: Page) {
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "General" })).toBeVisible();
}

test("records a global shortcut and turns it off", async ({ page }) => {
  await openDashboard(page);
  await openGeneral(page);
  await page.getByRole("button", { name: "Set a shortcut" }).click();
  const recording = page.getByRole("button", { name: "Press the keys…" });
  await expect(recording).toBeVisible();

  // Not a shortcut that other programs need, and nothing in DevLab reacts.
  await page.keyboard.press("Control+KeyK");
  await expect(page.getByText("Hold at least two of")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Set a shortcut" })).toBeFocused();

  // With the keyboard. Space must not press the button.
  await page.keyboard.press("Enter");
  await expect(recording).toBeVisible();
  await page.keyboard.press("Control+Shift+Space");
  const saved = page.getByRole("button", { name: /^Global shortcut: / });
  await expect(saved).toHaveAccessibleName(/(Ctrl\+Shift\+Space|⌃⇧Space)/);
  await expect(recording).toHaveCount(0);

  await page.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByRole("button", { name: "Set a shortcut" })).toBeVisible();
});

test("keeps the old shortcut if another program uses the new one", async ({ page }) => {
  await openDashboard(page);
  await openGeneral(page);
  await page.getByRole("button", { name: "Set a shortcut" }).click();
  await page.keyboard.press("Control+Shift+KeyD");
  const saved = page.getByRole("button", { name: /^Global shortcut: / });
  await expect(saved).toHaveAccessibleName(/D\./);

  await page.evaluate(() => {
    localStorage.setItem("devlab.mock.shortcutTaken", "1");
  });
  await saved.click();
  await page.keyboard.press("Control+Shift+KeyE");
  await expect(page.getByText("Another program probably uses it.")).toBeVisible();
  await expect(saved).toHaveAccessibleName(/D\./);
});

test("keeps running only with a tray icon", async ({ page }) => {
  await openDashboard(page);
  await openGeneral(page);
  const tray = page.getByRole("checkbox", { name: "Tray icon" });
  const keep = page.getByRole("checkbox", { name: "Keep running in the tray" });
  await expect(tray).not.toBeChecked();
  await expect(keep).toBeDisabled();
  await tray.click();
  await keep.click();
  await expect(keep).toBeChecked();
  await tray.click();
  await expect(tray).not.toBeChecked();
  await expect(keep).not.toBeChecked();
  await expect(keep).toBeDisabled();
});

test("lists projects in the tray and opens them from there", async ({ page }) => {
  await openDashboard(page);
  await openProject(page, "web-app");
  // Its code loads on demand, and a new dev server has to compile it first.
  await expect(page.getByRole("heading", { level: 1, name: "web-app" })).toBeVisible({
    timeout: 20_000,
  });
  await expect.poll(() => stored(page, "trayProjects")).toContain('"name":"web-app"');
  const url = page.url();
  const id = url.slice(url.lastIndexOf("/") + 1);
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await send(page, "tray://open-project", id);
  await expect(page.getByRole("heading", { level: 1, name: "web-app" })).toBeVisible();

  // Unsaved changes still ask first.
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await openProject(page, "api");
  await page.getByRole("tab", { name: "Files" }).click();
  await page.getByRole("treeitem", { name: "package.json" }).click();
  await page.getByLabel("Contents of package.json").click();
  await page.keyboard.type("x");
  await expect(page.getByLabel("Unsaved changes").first()).toBeVisible();
  await send(page, "tray://open-project", id);
  await expect(page.getByRole("alertdialog", { name: "Save your changes?" })).toBeVisible();
});

test("watches only the open project, and refreshes it", async ({ page }) => {
  await openDashboard(page);
  expect(await stored(page, "watching")).toBeNull();
  await openProject(page, "web-app");
  await watched(page).toBe('"/mock/projects/web-app"');
  await page.getByRole("tab", { name: "Files" }).click();
  await page.getByRole("treeitem", { name: "README.md" }).click();

  // Another program changes the open file.
  await page.evaluate(() => {
    const change = { file: "README.md", text: "# From outside" };
    localStorage.setItem("devlab.mock.externalChange", JSON.stringify(change));
  });
  await send(page, "watch://changed", "/mock/projects/other");
  await expect(page.getByText("From outside")).toHaveCount(0);
  await send(page, "watch://changed", "/mock/projects/web-app");
  await expect(page.getByText("From outside").first()).toBeVisible();
  await expect(page.getByText("Refreshed web-app")).toHaveCount(0);

  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await watched(page).toBe("null");
  await openProject(page, "api");
  await watched(page).toBe('"/mock/projects/api"');
});

test("doesn't watch if the background refresh is off", async ({ page }) => {
  await openDashboard(page);
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Activity" }).click();
  await page.getByRole("checkbox", { name: "Refresh in the background" }).click();
  await expect(page.getByRole("checkbox", { name: "Refresh in the background" })).not.toBeChecked();
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await openProject(page, "web-app");
  await expect(page.getByRole("heading", { level: 1, name: "web-app" })).toBeVisible();
  await page.waitForTimeout(500);
  expect(await stored(page, "watching")).toBeNull();
});
