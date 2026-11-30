export interface LinesInputProps {
  id: string;
  label: string;
  hint: string;
  value: string;
  /** Shown instead of nothing when the value can't be saved. */
  problem?: string | null;
  onChange: (value: string) => void;
}

/** A text box with one entry per line. */
export function LinesInput({ id, label, hint, value, problem, onChange }: LinesInputProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-small font-medium">
        {label}
      </label>
      <p id={`${id}-hint`} className="text-small text-muted-foreground">
        {hint}
      </p>
      <textarea
        id={id}
        rows={4}
        spellCheck={false}
        aria-describedby={problem ? `${id}-hint ${id}-problem` : `${id}-hint`}
        aria-invalid={Boolean(problem)}
        className="w-full rounded-md border border-input bg-transparent px-2.5 py-1.5 font-mono text-small outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive dark:bg-input/30"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      {problem ? (
        <p id={`${id}-problem`} role="alert" className="text-small text-destructive">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
