import { lazy, Suspense, useDeferredValue } from "react";
import { SplitView } from "@/components/common/SplitView";
import { basename, relDirname } from "@/core/paths";
import { LoadingFile } from "./LoadingFile";

const CodeEditor = lazy(async () => ({ default: (await import("./CodeEditor")).CodeEditor }));
const Markdown = lazy(async () => ({
  default: (await import("@/components/common/Markdown")).Markdown,
}));

/** "source" is the only view of files that aren't markdown. */
export type TextView = "rendered" | "split" | "source";

export interface TextFileProps {
  file: string;
  text: string;
  view: TextView;
  /** Read-only without it. */
  onChange: ((text: string) => void) | undefined;
  onOpenFile: (path: string) => void;
}

export function TextFile({ file, text, view, onChange, onOpenFile }: TextFileProps) {
  const previewed = useDeferredValue(text); // keeps typing smooth in long files

  const editor = (
    <CodeEditor value={text} fileName={basename(file)} {...(onChange ? { onChange } : {})} />
  );
  const preview = (
    <div className="p-4">
      <Markdown text={previewed} files={{ folder: relDirname(file), onOpen: onOpenFile }} />
    </div>
  );

  return (
    <Suspense fallback={<LoadingFile />}>
      {view === "rendered" ? (
        preview
      ) : view === "split" ? (
        <SplitView left={editor} right={preview} />
      ) : (
        editor
      )}
    </Suspense>
  );
}
