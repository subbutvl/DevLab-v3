import type { ReactNode } from "react";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { LoadingFile } from "./LoadingFile";
import { OtherContent } from "./OtherContent";
import { useOpenedFile } from "./queries";
import { TextFile } from "./TextFile";

export interface FileViewerProps {
  projectPath: string;
  /** Relative to the project. Give each file its own `key`. */
  file: string;
  /** Opens another file of the project, from a link in this one. */
  onOpenFile: (path: string) => void;
  /** Offered when DevLab can't show the file. */
  handOff: ReactNode;
}

/** Shows a file of any project, read-only. Markdown is rendered. */
export function FileViewer({ projectPath, file, onOpenFile, handOff }: FileViewerProps) {
  const opened = useOpenedFile(projectPath, file);
  if (opened.isError) {
    return (
      <ErrorPanel
        title="Couldn't open the file"
        error={opened.error}
        onRetry={() => void opened.refetch()}
      />
    );
  }
  if (!opened.data) return <LoadingFile />;
  const { content } = opened.data;
  if (content.kind !== "text") {
    return <OtherContent opened={opened.data} file={file} handOff={handOff} />;
  }
  return (
    <TextFile
      file={file}
      text={content.text}
      view={/\.(md|markdown)$/i.test(file) ? "rendered" : "source"}
      onChange={undefined}
      onOpenFile={onOpenFile}
    />
  );
}
