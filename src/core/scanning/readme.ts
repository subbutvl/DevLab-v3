/**
 * README summary, ported from DevLab-V2 (docs/LEGACY-NOTES.md): the first real paragraph
 * of the first 4 KB, inline markdown stripped, cut at a word boundary near 200 characters.
 */

/** In the order they are tried. */
export const README_NAMES = ["README.md", "readme.md", "Readme.md"];

export const README_READ_BYTES = 4096;
const MAX_LENGTH = 200;

export function summarizeMarkdown(input: string): string {
  let text = input.replace(/^\uFEFF/, "");

  // YAML front matter at the top.
  if (text.startsWith("---")) {
    const end = text.indexOf("\n---", 3);
    if (end !== -1) text = text.slice(end + 4);
  }

  const paragraph: string[] = [];
  let inFence = false;
  let inHtmlComment = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (inHtmlComment) {
      if (line.includes("-->")) inHtmlComment = false;
      continue;
    }
    if (line.startsWith("<!--")) {
      if (!line.includes("-->")) inHtmlComment = true;
      continue;
    }
    if (/^(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    if (line.length === 0) {
      if (paragraph.length > 0) break;
      continue;
    }
    if (/^#{1,6}\s/.test(line)) continue; // heading
    if (/^[-*_]{3,}\s*$/.test(line)) continue; // horizontal rule
    if (/^!\[.*]\(.*\)\s*$/.test(line)) continue; // image-only line
    if (/^\[[!\w-]+\]:/.test(line)) continue; // reference link
    if (/^<[a-zA-Z!]/.test(line)) continue; // HTML tag line

    paragraph.push(line);
  }

  if (paragraph.length === 0) return "";
  return truncate(stripInlineMarkdown(paragraph.join(" ")), MAX_LENGTH);
}

function stripInlineMarkdown(s: string): string {
  return s
    .replace(/!\[([^\]]*)]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(^|\W)\*([^*]+)\*/g, "$1$2")
    .replace(/(^|\W)_([^_]+)_/g, "$1$2")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
