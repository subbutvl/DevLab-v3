import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import { useEffect, useRef } from "react";
import { toastError } from "@/lib/utils/toast";
import { codeTheme } from "./codeTheme";

/** Highlighting longer files is slow. */
const MAX_HIGHLIGHTED = 256 * 1024;

export interface CodeViewProps {
  text: string;
  /** Decides the language. */
  fileName: string;
}

/**
 * Read-only code with line numbers. CodeMirror only draws the lines that can be seen, so
 * 1 MB is no problem. Large: load it with `lazy()`. Languages load when they are needed.
 */
export function CodeView({ text, fileName }: CodeViewProps) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!host.current) return;
    const language = new Compartment();
    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: text,
        extensions: [
          lineNumbers(),
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          // Not editable means not focusable, but the keyboard has to be able to scroll.
          EditorView.contentAttributes.of({
            tabindex: "0",
            "aria-label": `Contents of ${fileName}`,
            "aria-readonly": "true",
          }),
          language.of([]),
          codeTheme,
        ],
      }),
    });

    let closed = false;
    const found =
      text.length <= MAX_HIGHLIGHTED
        ? LanguageDescription.matchFilename(languages, fileName)
        : null;
    found?.load().then(
      (support) => {
        if (!closed) view.dispatch({ effects: language.reconfigure(support) });
      },
      (error: unknown) => {
        toastError(`Couldn't load the highlighting for ${found.name}`, error);
      },
    );

    return () => {
      closed = true;
      view.destroy();
    };
  }, [text, fileName]);

  return <div ref={host} className="h-full min-h-0" />;
}
