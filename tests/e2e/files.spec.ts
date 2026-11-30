import { expect, test, type Page } from "@playwright/test";

// Mock backend: every project has the files in src/lib/ipc/mockFiles.ts. "web-app" also has
// its own README and package.json. The database is in memory, so nothing reloads the page.

async function openProject(page: Page) {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await page.getByRole("grid").getByText("web-app", { exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "web-app" })).toBeVisible();
}

async function openFiles(page: Page) {
  await openProject(page);
  await page.getByRole("tab", { name: "Files" }).click();
  await expect(item(page, "src")).toBeVisible();
}

const tree = (page: Page) => page.getByRole("tree", { name: "Files" });
const item = (page: Page, name: string) => tree(page).getByRole("treeitem", { name, exact: true });
const preview = (page: Page, file: string) =>
  page.getByRole("region", { name: `Preview of ${file}` });

test("shows the tree and highlighted code; going back works", async ({ page }) => {
  await openFiles(page);
  await expect(tree(page).getByRole("treeitem").first()).toHaveText("broken");
  await item(page, "src").click();
  await expect(item(page, "src")).toHaveAttribute("aria-expanded", "true");
  await item(page, "main.ts").click();
  await expect(item(page, "main.ts")).toHaveAttribute("aria-selected", "true");

  const code = preview(page, "src/main.ts").getByLabel("Contents of main.ts");
  await expect(code).toContainText("export const answer: number = 42;");
  await expect(code).toHaveAttribute("contenteditable", "false");
  // Highlighted: the keyword has a class of its own.
  await expect(code.locator("span[class]", { hasText: /^export$/ })).toBeVisible();

  await item(page, "package.json").click();
  await expect(preview(page, "package.json")).toContainText("@mock/storefront");
  await page.goBack();
  await expect(code).toBeVisible();

  // Open folders stay open in other tabs.
  await page.getByRole("tab", { name: "Overview" }).click();
  await expect(page.getByRole("region", { name: "README.md" })).toBeVisible();
  await page.getByRole("tab", { name: "Files" }).click();
  await expect(item(page, "main.ts")).toBeVisible();
  await expect(page.getByText("No file open")).toBeVisible();
});

test("hides ignored files and build folders until asked", async ({ page }) => {
  await openFiles(page);
  await expect(item(page, "debug.log (ignored)")).toBeHidden();
  await expect(item(page, "node_modules (ignored)")).toBeHidden();

  await page.getByRole("checkbox", { name: "Show ignored files" }).click();
  await item(page, "node_modules (ignored)").click();
  await expect(item(page, "react (ignored)")).toBeVisible();
  await item(page, "debug.log (ignored)").click();
  await expect(preview(page, "debug.log")).toContainText("Started");
});

test("previews images and markdown, and follows links between files", async ({ page }) => {
  await openProject(page);
  await page
    .getByRole("region", { name: "README.md" })
    .getByRole("button", { name: "the guide" })
    .click();
  await expect(page.getByRole("tab", { name: "Files" })).toHaveAttribute("aria-selected", "true");
  // Its folder opens by itself.
  await expect(item(page, "guide.md")).toHaveAttribute("aria-selected", "true");

  const guide = preview(page, "docs/guide.md");
  await expect(guide.getByRole("heading", { name: "Guide", exact: true })).toBeVisible();
  await expect(guide.getByText("outside")).toBeVisible();
  await expect(guide.getByRole("button", { name: "outside" })).toHaveCount(0);
  await guide.getByRole("radio", { name: "Source" }).click();
  await expect(guide.getByLabel("Contents of guide.md")).toContainText("# Guide");
  await guide.getByRole("radio", { name: "Rendered" }).click();
  await guide.getByRole("button", { name: "the readme" }).click();
  await expect(preview(page, "README.md").getByRole("heading", { name: "Usage" })).toBeVisible();
  await page.goBack();
  await guide.getByRole("button", { name: "the code" }).click();
  await expect(preview(page, "src/main.ts")).toContainText("Starts the app");

  await item(page, "logo.png").click();
  const image = preview(page, "logo.png").getByRole("img", { name: "logo.png" });
  await expect(image).toHaveJSProperty("naturalWidth", 1);
});

test("offers other programs for what it can't show", async ({ page }) => {
  await openFiles(page);
  await item(page, "data.bin").click();
  await expect(preview(page, "data.bin")).toContainText("Not a text file");
  await expect(preview(page, "data.bin")).toContainText("2.0 KB");
  await preview(page, "data.bin").getByRole("button", { name: "Open in VS Code" }).click();

  await item(page, "video.txt").click();
  await expect(preview(page, "video.txt")).toContainText("Too large to show");
  await preview(page, "video.txt")
    .getByRole("button", { name: /^Show in (Explorer|Finder)$/ })
    .click();

  await item(page, "outside (link)").click();
  await expect(preview(page, "outside")).toContainText("DevLab doesn't follow links.");
  await expect(preview(page, "outside").getByRole("button", { name: /^Show in/ })).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("devlab.mock.launches")))
    .toBe(
      JSON.stringify([
        "editor vscode /mock/projects/web-app",
        "reveal /mock/projects/web-app/video.txt",
      ]),
    );
});

test("can be used with the keyboard", async ({ page }) => {
  await openFiles(page);
  await page.getByRole("tab", { name: "Overview" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Files" })).toBeFocused();

  await item(page, "broken").focus();
  await page.keyboard.type("src");
  await expect(item(page, "src")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(item(page, "long.ts")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(item(page, "long.ts")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(preview(page, "src/main.ts")).toContainText("Starts the app");
  await expect(item(page, "main.ts")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(item(page, "src")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(item(page, "main.ts")).toBeHidden();
  await page.keyboard.press("Home");
  await expect(item(page, "broken")).toBeFocused();
});

test("says what is wrong with a folder and can try again", async ({ page }) => {
  await openFiles(page);
  await item(page, "broken").click();
  const error = tree(page).getByRole("treeitem", { name: /Couldn't open this folder/ });
  await expect(error).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem("devlab.mock.folderFixed", "1");
  });
  await error.click();
  await expect(item(page, "fixed.txt")).toBeVisible();

  await item(page, "docs").click();
  await item(page, "images").click();
  await expect(item(page, "This folder is empty")).toBeVisible();
});

test("handles large folders and files", async ({ page }) => {
  await openFiles(page);
  await item(page, "large").click();
  await expect(item(page, "file-0001.txt")).toBeVisible();
  expect(await tree(page).getByRole("treeitem").count()).toBeLessThan(80);

  await item(page, "file-0001.txt").focus();
  await page.keyboard.type("file-1999");
  const last = item(page, "file-1999.txt");
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  const note = item(page, "Only the first 2000 of 2500 are shown");
  await expect(note).toBeFocused();
  await expect(note).toBeInViewport({ ratio: 1 });

  await page.keyboard.press("Home");
  await page.keyboard.type("src");
  await page.keyboard.press("ArrowRight");
  await item(page, "long.ts").click();
  const code = preview(page, "src/long.ts").getByLabel("Contents of long.ts");
  await expect(code).toContainText("value1 = 1;");
  expect(await code.locator(".cm-line").count()).toBeLessThan(200);
  // It can be scrolled with the keyboard.
  await code.focus();
  await page.keyboard.press("PageDown");
  await expect(code.getByText("export const value1 = 1;")).not.toBeInViewport();
});
