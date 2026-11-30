import { useState, type SyntheticEvent } from "react";
import { toast } from "sonner";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Button } from "@/components/ui/button";
import { parseLines } from "@/core/apps";
import { validateIgnorePatterns } from "@/core/preferences";
import { usePreferences } from "@/features/preferences";
import { LinesInput } from "./LinesInput";

/** Extra folders to skip while scanning (SPEC-phase-1.md §6). */
export function IgnorePatterns() {
  const { query, save } = usePreferences();

  if (query.isError) {
    return (
      <ErrorPanel
        title="Couldn't load the ignore patterns"
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    );
  }
  if (!query.data) return null;
  const saved = query.data.ignorePatterns.join("\n");

  return (
    <IgnorePatternsForm
      key={saved} // start again from the saved value when it changes
      saved={saved}
      isSaving={save.isPending}
      onSave={(ignorePatterns) => {
        save.mutate(
          { ignorePatterns },
          { onSuccess: () => toast.success("Ignore patterns saved") },
        );
      }}
    />
  );
}

interface IgnorePatternsFormProps {
  saved: string;
  isSaving: boolean;
  onSave: (patterns: string[]) => void;
}

function IgnorePatternsForm({ saved, isSaving, onSave }: IgnorePatternsFormProps) {
  const [text, setText] = useState(saved);
  const patterns = parseLines(text);
  const problem = validateIgnorePatterns(patterns);
  const isChanged = patterns.join("\n") !== saved;

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (problem === null && isChanged) onSave(patterns);
  };

  return (
    <form onSubmit={submit} className="mt-5 flex flex-col gap-2">
      <LinesInput
        id="ignore-patterns"
        label="Also ignore"
        hint='Folder names to skip, one per line. * matches anything, as in "*-backup". Hidden and generated folders, such as node_modules, are always skipped. The next scan uses your changes. Projects already in DevLab stay.'
        value={text}
        problem={problem}
        onChange={setText}
      />
      <div className="flex justify-end">
        <Button type="submit" disabled={problem !== null || !isChanged || isSaving}>
          Save
        </Button>
      </div>
    </form>
  );
}
