import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView, highlightActiveLine, keymap, lineNumbers } from "@codemirror/view";
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { toastError } from "@/lib/utils/toast";
import { codeTheme } from "./codeTheme";

/** Highlighting longer files is slow. */
const MAX_HIGHLIGHTED = 256 * 1024;

export interface CodeEditorProps {
  /** With `\n` line breaks. A value that the editor didn't report itself replaces its text. */
  value: string;
  /** Decides the language. */
  fileName: string;
  /** Read-only without it. Has to pass the text on to `value` right away. */
  onChange?: (text: string) => void;
}

/**
 * Code with line numbers. CodeMirror only draws the lines that can be seen, so 1 MB is no
 * problem. Tab moves on to the next control, so the keyboard doesn't get stuck in it.
 * Large: load it with `lazy()`. Languages load when they are needed.
 */
export function CodeEditor({ value, fileName, onChange }: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  /** What the editor contains. */
  const known = useRef(value);
  const editable = onChange !== undefined;

  const reportChange = useEffectEvent((text: string) => {
    known.current = text;
    onChange?.(text);
  });
  const initialText = useEffectEvent(() => value);

  useEffect(() => {
    if (!host.current) return;
    const text = initialText();
    known.current = text;
    const language = new Compartment();
    const label = `Contents of ${fileName}`;
    const mode: Extension = editable
      ? [
          history(),
          highlightActiveLine(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorView.contentAttributes.of({ tabindex: "0", "aria-label": label }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const next = update.state.doc.toString();
              if (next !== known.current) reportChange(next);
            }
          }),
        ]
      : [
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          // Not editable means not focusable, but the keyboard has to be able to scroll.
          EditorView.contentAttributes.of({
            tabindex: "0",
            "aria-label": label,
            "aria-readonly": "true",
          }),
        ];
    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: text,
        extensions: [lineNumbers(), mode, language.of([]), codeTheme],
      }),
    });
    editor.current = view;

    const found =
      text.length <= MAX_HIGHLIGHTED
        ? LanguageDescription.matchFilename(languages, fileName)
        : null;
    found?.load().then(
      (support) => {
        if (editor.current === view) view.dispatch({ effects: language.reconfigure(support) });
      },
      (error: unknown) => {
        toastError(`Couldn't load the highlighting for ${found.name}`, error);
      },
    );

    return () => {
      editor.current = null;
      view.destroy();
    };
  }, [fileName, editable]);

  // For example after reloading the file. Typing never gets here: `known` is up to date.
  useLayoutEffect(() => {
    const view = editor.current;
    if (!view || value === known.current) return;
    known.current = value;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
  }, [value]);

  return <div ref={host} className="h-full min-h-0" />;
}
