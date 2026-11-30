import { ImageIcon } from "lucide-react";
import { createContext, useContext, type MouseEvent, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import { classifyLink, headingSlug } from "@/core/links";
import { WebLink } from "./WebLink";

export interface MarkdownProps {
  /** Untrusted. Raw HTML in it is dropped. */
  text: string;
}

/** Badges are images inside links. Links can't be nested, so those images are just text. */
const InsideLink = createContext(false);

/** Scrolls to a heading or footnote in the same document. */
function scrollToTarget(event: MouseEvent<HTMLElement>, slug: string): void {
  const root = event.currentTarget.closest("[data-markdown]");
  const target =
    root?.querySelector(`[id="${CSS.escape(slug)}"]`) ??
    [...(root?.querySelectorAll("h1, h2, h3, h4, h5, h6") ?? [])].find(
      (heading) => headingSlug(heading.textContent) === slug,
    );
  target?.scrollIntoView({ block: "start" });
}

interface MarkdownLinkProps {
  href: string;
  /** Footnotes link back to it. */
  id: string | undefined;
  children: ReactNode;
}

function MarkdownLink({ href, id, children }: MarkdownLinkProps) {
  const link = classifyLink(href);
  const content = <InsideLink value={true}>{children}</InsideLink>;
  switch (link.kind) {
    case "web":
      return <WebLink url={link.url}>{content}</WebLink>;
    case "heading":
      return (
        <button
          type="button"
          id={id}
          className="markdown-link"
          onClick={(event) => {
            scrollToTarget(event, link.slug);
          }}
        >
          {content}
        </button>
      );
    case "other":
      return <span title={`${href} (opening files: Phase 2)`}>{content}</span>;
  }
}

/** Images are never loaded: that would tell a server that the README was opened. */
function MarkdownImage({ src, alt }: { src: string; alt: string }) {
  const insideLink = useContext(InsideLink);
  const link = classifyLink(src);
  const label = (
    <span className="inline-flex items-center gap-1">
      <ImageIcon className="size-3.5 shrink-0" aria-hidden />
      {alt || "Image"}
    </span>
  );
  if (insideLink || link.kind !== "web") return <span title={src}>{label}</span>;
  return <WebLink url={link.url}>{label}</WebLink>;
}

const components: Components = {
  a: ({ href, id, children }) => (
    <MarkdownLink href={href ?? ""} id={id}>
      {children}
    </MarkdownLink>
  ),
  img: ({ src, alt }) => <MarkdownImage src={typeof src === "string" ? src : ""} alt={alt ?? ""} />,
  // Wide content scrolls by itself. Focusable, so it also scrolls with the keyboard.
  pre: ({ children }) => <pre tabIndex={0}>{children}</pre>,
  table: ({ children }) => (
    <div className="overflow-x-auto" tabIndex={0}>
      <table>{children}</table>
    </div>
  ),
  input: ({ checked }) => (
    <input
      type="checkbox"
      disabled
      checked={checked === true}
      readOnly
      aria-label={checked === true ? "Done" : "Not done"}
    />
  ),
};

/**
 * Read-only markdown (DESIGN-SYSTEM.md → Markdown rendering). Large because of the syntax
 * highlighting: load it with `lazy()`.
 */
export function Markdown({ text }: MarkdownProps) {
  return (
    <div data-markdown className="markdown">
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={components}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
