import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

/** Uses the app's tokens, so it follows the theme by itself. */
const look = EditorView.theme({
  "&": { height: "100%", fontSize: "12px", backgroundColor: "transparent" },
  "&.cm-focused": { outline: "2px solid var(--ring)", outlineOffset: "-2px" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "18px" },
  ".cm-content": { padding: "8px 0", caretColor: "var(--foreground)" },
  ".cm-activeLine": { backgroundColor: "color-mix(in oklch, var(--muted) 50%, transparent)" },
  ".cm-gutters": {
    backgroundColor: "var(--background)",
    color: "var(--muted-foreground)",
    border: "none",
  },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 12px 0 16px" },
});

/** The same colors as code blocks in markdown (src/markdown.css). */
const colors = HighlightStyle.define([
  { tag: [tags.comment, tags.quote], color: "var(--code-comment)" },
  {
    tag: [tags.keyword, tags.typeName, tags.modifier, tags.operatorKeyword],
    color: "var(--code-keyword)",
  },
  {
    tag: [tags.function(tags.variableName), tags.definition(tags.variableName), tags.className],
    color: "var(--code-title)",
  },
  {
    tag: [
      tags.number,
      tags.bool,
      tags.null,
      tags.atom,
      tags.attributeName,
      tags.propertyName,
      tags.meta,
    ],
    color: "var(--code-constant)",
  },
  { tag: [tags.string, tags.regexp, tags.special(tags.string)], color: "var(--code-string)" },
  { tag: [tags.tagName, tags.inserted], color: "var(--code-tag)" },
  { tag: tags.deleted, color: "var(--code-deletion)" },
  { tag: tags.heading, color: "var(--code-constant)", fontWeight: "600" },
  { tag: tags.strong, fontWeight: "600" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: [tags.link, tags.url], color: "var(--code-string)", textDecoration: "underline" },
]);

export const codeTheme: Extension = [look, syntaxHighlighting(colors)];
