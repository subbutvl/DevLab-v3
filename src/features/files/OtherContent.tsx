import { FileQuestion, Folder } from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { basename } from "@/core/paths";
import type { OpenedFile } from "@/lib/ipc/files";
import { formatBytes, formatDateTime } from "@/lib/utils/format";

export interface OtherContentProps {
  opened: OpenedFile;
  file: string;
  /** Offered when DevLab can't show the file. */
  handOff: ReactNode;
}

/** Everything but text: images, folders, and what can't be shown. */
export function OtherContent({ opened, file, handOff }: OtherContentProps) {
  const { content, sizeBytes, modifiedAt } = opened;
  switch (content.kind) {
    case "text":
      return null;
    case "image":
      // Scripts in an SVG don't run in <img>, and it can't load anything else.
      return (
        <div className="flex min-h-full items-center justify-center p-4">
          <img
            src={`data:${content.mime};base64,${content.data}`}
            alt={basename(file)}
            className="max-w-full border bg-muted/40"
          />
        </div>
      );
    case "folder":
      return (
        <EmptyState
          icon={Folder}
          title="This is a folder"
          hint="Open it in the list on the left to see its files."
        />
      );
    case "binary":
    case "tooLarge":
      return (
        <EmptyState
          icon={FileQuestion}
          title={content.kind === "binary" ? "Not a text file" : "Too large to show"}
          hint={`${formatBytes(sizeBytes)} · changed ${formatDateTime(modifiedAt)}. ${
            content.kind === "binary"
              ? "DevLab shows UTF-8 text and images."
              : "DevLab shows text up to 1 MB and images up to 10 MB."
          }`}
          action={handOff}
        />
      );
  }
}
