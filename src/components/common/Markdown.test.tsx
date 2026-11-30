import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openLink } from "@/lib/ipc/links";
import { Markdown } from "./Markdown";

vi.mock("@/lib/ipc/links", () => ({ openLink: vi.fn(() => Promise.resolve()) }));

describe("Markdown", () => {
  beforeEach(() => {
    vi.mocked(openLink).mockClear();
  });

  it("drops raw HTML", () => {
    const { container } = render(
      <Markdown
        text={
          '<script>window.pwned = true</script>\n\n<img src="x" onerror="alert(1)">\n\n' +
          '<iframe src="https://example.com"></iframe>\n\nSafe <b onclick="alert(1)">text</b>.\n\n' +
          "<style>body { display: none }</style>"
        }
      />,
    );
    expect(container.querySelector("script, img, iframe, b, style, [onclick]")).toBeNull();
    expect(screen.getByText(/Safe text/)).toBeInTheDocument();
  });

  it("never loads images: they are links, or text inside another link", () => {
    const { container } = render(
      <Markdown
        text={
          "![Screenshot](https://example.com/s.png)\n\n![Local](docs/a.png)\n\n" +
          "[![Build](https://example.com/b.svg)](https://example.com/build)"
        }
      />,
    );
    expect(container.querySelector("img, [src], [srcset]")).toBeNull();
    expect(screen.getByRole("link", { name: "Screenshot" })).toHaveAttribute(
      "title",
      "https://example.com/s.png",
    );
    expect(screen.queryByRole("link", { name: "Local" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Build" })).toHaveAttribute(
      "title",
      "https://example.com/build",
    );
    expect(container.querySelector("a a")).toBeNull();
  });

  it("opens web links in the browser and never has an href", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <Markdown
        text={
          "[site](https://example.com/docs) https://example.org <https://example.net> " +
          "[bad](javascript:alert(1)) [file](docs/a.md) [local](file:///C:/x.exe) [ref]\n\n" +
          "[ref]: vbscript:x"
        }
      />,
    );
    expect(container.querySelector("[href]")).toBeNull();
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("title"))).toEqual([
      "https://example.com/docs",
      "https://example.org/",
      "https://example.net/",
    ]);

    await user.click(screen.getByRole("link", { name: "site" }));
    screen.getByRole("link", { name: "https://example.org" }).focus();
    await user.keyboard("{Enter}");
    expect(vi.mocked(openLink).mock.calls).toEqual([
      ["https://example.com/docs"],
      ["https://example.org/"],
    ]);
  });

  it("opens files in the project, and images as files", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const { container } = render(
      <Markdown
        text={
          "[code](../src/a.ts) ![Logo](logo.png) [![Badge](b.png)](/LICENSE) " +
          "[outside](../../secret.txt) [drive](C:/x.txt)"
        }
        files={{ folder: "docs", onOpen }}
      />,
    );
    expect(container.querySelector("img, [href], button button, a button")).toBeNull();
    const names = screen.getAllByRole("button").map((button) => button.textContent);
    expect(names).toEqual(["code", "Logo", "Badge"]);
    for (const button of screen.getAllByRole("button")) await user.click(button);
    expect(onOpen.mock.calls).toEqual([["src/a.ts"], ["docs/logo.png"], ["LICENSE"]]);
  });

  it("scrolls to headings and footnotes", async () => {
    const scrolledTo: (string | null)[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolledTo.push(this.textContent.trim() || this.id);
    };
    const user = userEvent.setup();
    const { container } = render(
      <Markdown text={"[Go](#whats-new)\n\nText[^1].\n\n## What's new?\n\n[^1]: The note."} />,
    );
    await user.click(screen.getByRole("button", { name: "Go" }));
    expect(scrolledTo).toEqual(["What's new?"]);

    const reference = container.querySelector("sup button");
    const back = container.querySelector("section button");
    if (!reference || !back) throw new Error("no footnote links");
    await user.click(reference);
    expect(scrolledTo[1]).toContain("The note.");
    await user.click(back);
    expect(scrolledTo[2]).toBe("1"); // the number in the text
  });

  it("highlights known languages and shows others as they are", () => {
    const { container } = render(
      <Markdown text={"```ts\nconst a = 1;\n```\n\n```nope\n<b>x</b>\n```"} />,
    );
    expect(container.querySelector(".hljs-keyword")).toHaveTextContent("const");
    expect(screen.getByText("<b>x</b>")).toBeInTheDocument();
  });
});
