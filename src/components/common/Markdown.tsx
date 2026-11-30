import { ImageIcon } from "lucide-react";
import { createContext, useContext, type MouseEvent, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import { classifyLink, headingSlug, resolveFileLink } from "@/core/links";
import { WebLink } from "./WebLink";

export interface MarkdownProps {
  /** Untrusted. Raw HTML in it is dropped. */
  text: string;
  /** Makes links to files in the project work. */
  files?: FileLinks;
}

interface FileLinks {
  /** The folder of this document, relative to the project. */
  folder: string;
  onOpen: (path: string) => void;
}

const Files = createContext<FileLinks | undefined>(undefined);

/** A link to a file in the project, or just its text if that isn't possible. */
function FileLink({ href, children }: { href: string; children: ReactNode }) {
  const files = useContext(Files);
  const path = files ? resolveFileLink(href, files.folder) : null;
  if (!files || path === null) return <span title={href}>{children}</span>;
  return (
    <button
      type="button"
      title={path}
      className="markdown-link"
      onClick={() => {
        files.onOpen(path);
      }}
    >
      {children}
    </button>
  );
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
      return <FileLink href={href}>{content}</FileLink>;
  }
}

/**
 * Images are never loaded: on the web, that would tell a server that the file was opened.
 * They are links instead, also to images in the project.
 */
function MarkdownImage({ src, alt }: { src: string; alt: string }) {
  const insideLink = useContext(InsideLink);
  const link = classifyLink(src);
  const label = (
    <span className="inline-flex items-center gap-1">
      <ImageIcon className="size-3.5 shrink-0" aria-hidden />
      {alt || "Image"}
    </span>
  );
  if (insideLink) return <span title={src}>{label}</span>;
  if (link.kind === "web") return <WebLink url={link.url}>{label}</WebLink>;
  return <FileLink href={src}>{label}</FileLink>;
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
export function Markdown({ text, files }: MarkdownProps) {
  return (
    <Files value={files}>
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
    </Files>
  );
}
