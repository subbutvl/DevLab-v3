import { LibraryBig } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ContextFile } from "@/core/context/find";
import { formatDetails, libraryFileProblem, newDetails, slugify } from "@/core/library/item";
import { basename, relDirname } from "@/core/paths";
import { useOpenedFile } from "@/features/files";
import { addItem } from "@/lib/ipc/library";
import { ItemDialog } from "./ItemDialog";
import { useLibraryState, useRefreshLibrary } from "./useLibrary";

/** Suggests a name: skills and nested files are better known by their folder. */
function suggestName({ path, project }: ContextFile): string {
  const file = basename(path);
  const folder = basename(relDirname(path));
  if (/^skill\.md$/i.test(file) && folder !== "") return folder;
  return `${file.replace(/^\./, "").replace(/\.[^.]+$/, "")} from ${project.name}`.slice(0, 80);
}

export interface AddToLibraryProps {
  /** Its content is shown, so it may be read. */
  file: ContextFile;
}

/** Adds a copy of a found file to the library. The file itself doesn't change. */
export function AddToLibrary({ file }: AddToLibraryProps) {
  const library = useLibraryState();
  const opened = useOpenedFile(file.project.path, file.path);
  const refresh = useRefreshLibrary();
  /** The text when the dialog was opened: a refresh must not change what is edited. */
  const [text, setText] = useState<string | null>(null);

  const content = opened.data?.content;
  let problem = libraryFileProblem(file.path);
  if (!library.data || library.data.problem) problem = "Set up your library first";
  else if (content?.kind !== "text") problem ??= "Only text files can be added";

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={problem !== null}
        title={problem ?? undefined}
        onClick={() => {
          if (content?.kind === "text") setText(content.text);
        }}
      >
        <LibraryBig aria-hidden />
        Add to library…
      </Button>
      {text !== null ? (
        <ItemDialog
          title="Add to the library"
          description={`This adds a copy of ${file.path} from ${file.project.name}. The file itself doesn't change.`}
          confirmLabel="Add"
          fileName={basename(file.path)}
          initial={{
            type: file.type,
            fields: { name: suggestName(file), description: "", tags: "" },
            text,
          }}
          canChooseType
          hasDetails
          toJson={({ type, fields }) => formatDetails(newDetails(type, fields, file.path))}
          onSave={async ({ draft, json, text: checked }) => {
            if (json === null) throw new Error("The details aren't valid.");
            const name = draft.fields.name.trim();
            await addItem({
              type: draft.type,
              slug: slugify(name),
              json,
              fileName: basename(file.path),
              text: checked,
            });
            toast.success(`Added ${name} to the library`);
            await refresh();
          }}
          onClose={() => {
            setText(null);
          }}
        />
      ) : null}
    </>
  );
}
