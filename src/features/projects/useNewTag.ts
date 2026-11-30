import { useState } from "react";
import { normalizeTag, tagsInUse, validateTag } from "@/core/tags";
import { useProjects } from "./queries";

/** The state of a TagInput. `submit` passes on a valid tag and empties the field. */
export function useNewTag(onAdd: (tag: string) => void) {
  const known = tagsInUse(useProjects().data ?? []);
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  return {
    value,
    problem,
    onChange: (next: string) => {
      setValue(next);
      setProblem(null);
    },
    submit: () => {
      const tag = normalizeTag(value, known);
      const found = validateTag(tag);
      setProblem(found);
      if (tag === null || found !== null) return;
      setValue("");
      onAdd(tag);
    },
  };
}
