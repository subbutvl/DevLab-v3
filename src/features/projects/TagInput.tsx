import { useId } from "react";
import { Input } from "@/components/ui/input";
import { tagsInUse } from "@/core/tags";
import { useProjects } from "./queries";

export interface TagInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Shown below the field. */
  problem: string | null;
  onEnter?: () => void;
}

/** A text field for one tag that suggests the tags already in use. */
export function TagInput({ value, onChange, problem, onEnter }: TagInputProps) {
  const id = useId();
  const known = tagsInUse(useProjects().data ?? []);
  return (
    <div className="flex flex-col gap-1.5">
      <Input
        aria-label="New tag"
        placeholder="Add a tag"
        autoComplete="off"
        list={`${id}-known`}
        value={value}
        aria-invalid={problem !== null}
        aria-describedby={problem ? `${id}-problem` : undefined}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing || !onEnter) return;
          event.preventDefault();
          onEnter();
        }}
      />
      <datalist id={`${id}-known`}>
        {known.map((tag) => (
          <option key={tag} value={tag} />
        ))}
      </datalist>
      {problem ? (
        <p id={`${id}-problem`} role="alert" className="text-small text-destructive">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
