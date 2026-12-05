import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Project } from "@/core/types";
import { useSaveNotes } from "../edits";
import { Panel } from "@/components/common/Panel";

export interface NotesPanelProps {
  /** Give each project its own `key`: the text is only read once. */
  project: Project;
}

export const SAVE_DELAY_MS = 500;

/** Saves after a short pause, and right away when the field or the page is left. */
export function NotesPanel({ project }: NotesPanelProps) {
  const { id } = project;
  const { mutate, isPending, isError, isSuccess } = useSaveNotes();
  const [text, setText] = useState(project.notes);
  const latest = useRef(project.notes);
  /** The last text that was sent to be saved. */
  const sent = useRef(project.notes);

  const save = useCallback(() => {
    sent.current = latest.current;
    mutate({ id, notes: latest.current });
  }, [id, mutate]);
  const saveChanges = useCallback(() => {
    if (latest.current !== sent.current) save();
  }, [save]);

  useEffect(() => {
    const timer = window.setTimeout(saveChanges, SAVE_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [text, saveChanges]);

  useEffect(() => {
    window.addEventListener("pagehide", saveChanges);
    return () => {
      window.removeEventListener("pagehide", saveChanges);
      saveChanges();
    };
  }, [saveChanges]);

  let status = null;
  if (isPending) status = "Saving…";
  else if (isError) {
    status = (
      <span className="flex items-center gap-1.5 text-destructive">
        Not saved
        <Button variant="outline" size="xs" onClick={save}>
          Retry
        </Button>
      </span>
    );
  } else if (isSuccess) status = "Saved";

  return (
    <Panel
      title="Notes"
      meta={
        <span role="status" className="text-small text-muted-foreground">
          {status}
        </span>
      }
    >
      <textarea
        aria-label="Notes"
        placeholder="Anything worth remembering about this project"
        rows={5}
        className="w-full resize-y rounded-md border border-input bg-transparent px-2.5 py-1.5 text-body outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30"
        value={text}
        onChange={(event) => {
          latest.current = event.target.value;
          setText(event.target.value);
        }}
        onBlur={saveChanges}
      />
    </Panel>
  );
}
