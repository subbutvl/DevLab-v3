import { describe, expect, it } from "vitest";
import { classifyLink, headingSlug, remoteWebUrl, resolveFileLink } from "./links";

describe("classifyLink", () => {
  it("accepts web links and headings", () => {
    expect(classifyLink("https://example.com/a b")).toEqual({
      kind: "web",
      url: "https://example.com/a%20b",
    });
    expect(classifyLink("#Getting-Started")).toEqual({ kind: "heading", slug: "getting-started" });
  });

  it.each([
    "",
    "docs/guide.md",
    "/etc/passwd",
    "//example.com",
    "https:docs/a.md",
    "javascript:alert(1)",
    "file:///C:/Windows/System32/calc.exe",
    "mailto:someone@example.com",
    "vscode://file/x",
    "https://github.com@evil.example/",
    "#%zz",
  ])("doesn't open %j", (href) => {
    expect(classifyLink(href)).toEqual({ kind: "other" });
  });
});

describe("resolveFileLink", () => {
  it.each([
    ["guide.md", "", "guide.md"],
    ["guide.md", "docs", "docs/guide.md"],
    ["./a/../b.md#part", "docs", "docs/b.md"],
    ["../src/main.ts?raw=1", "docs", "src/main.ts"],
    ["/README.md", "docs/deep", "README.md"],
    ["my%20file.md", "", "my file.md"],
    ["docs/", "", "docs"],
  ])("finds %s in %j", (href, folder, path) => {
    expect(resolveFileLink(href, folder)).toBe(path);
  });

  it.each([
    "../secret.txt",
    "a/../../secret.txt",
    "/../secret.txt",
    "%2e%2e/secret.txt",
    "..%2fsecret.txt",
    "..\\secret.txt",
    "//server/share/a.txt",
    "\\\\server\\share\\a.txt",
    "C:/Windows/win.ini",
    "/C:/Windows/win.ini",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "mailto:someone@example.com",
    "%zz",
    "#heading",
    "?x",
    "/",
    ".",
    "",
  ])("finds nothing for %j", (href) => {
    expect(resolveFileLink(href, "")).toBeNull();
  });
});

describe("headingSlug", () => {
  it("matches GitHub's ids", () => {
    expect(headingSlug("Getting started!")).toBe("getting-started");
    expect(headingSlug(" What's new in v2.0? ")).toBe("whats-new-in-v20");
    expect(headingSlug("Über_uns & mehr")).toBe("über_uns--mehr");
  });
});

describe("remoteWebUrl", () => {
  it.each([
    ["https://github.com/me/app.git", "https://github.com/me/app"],
    ["https://github.com/me/app/", "https://github.com/me/app"],
    ["git@github.com:me/app.git", "https://github.com/me/app"],
    ["ssh://git@gitlab.example.com:2222/me/app.git", "https://gitlab.example.com/me/app"],
  ])("turns %s into %s", (remote, url) => {
    expect(remoteWebUrl(remote)).toBe(url);
  });

  it.each([
    "git@work:me/app.git", // an alias from the SSH config
    "C:\\repos\\app.git",
    "C:/repos/app.git",
    "/srv/git/app.git",
    "../app.git",
    "file:///srv/git/app.git",
    "\\\\server\\share\\app.git",
    "",
  ])("has no web page for %j", (remote) => {
    expect(remoteWebUrl(remote)).toBeNull();
  });
});
