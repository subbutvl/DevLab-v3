import { Info } from "lucide-react";
import type { StackNote } from "@/core/stack/notes";

export interface StackNotesProps {
  notes: readonly StackNote[];
}

/** Known problems with their fixes, and what is needed. Nothing if there are none. */
export function StackNotes({ notes }: StackNotesProps) {
  if (notes.length === 0) return null;
  return (
    <ul aria-label="Good to know" className="flex flex-col gap-2">
      {notes.map(({ title, text, fix }) => (
        <li key={title} className="flex items-start gap-2 rounded-md border bg-muted/40 p-2">
          <Info className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <div className="flex min-w-0 flex-1 flex-col gap-1 text-caption wrap-anywhere text-foreground">
            <p className="font-medium">{title}</p>
            <p>{text}</p>
            {fix.length > 0 ? (
              <>
                <p>How to fix it after the project was created:</p>
                <ol className="list-decimal pl-4">
                  {fix.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
