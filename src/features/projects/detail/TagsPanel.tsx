import { X } from "lucide-react";
import { TagChip } from "@/components/common/TagChip";
import type { Project } from "@/core/types";
import { useAddTag, useRemoveTag } from "../edits";
import { TagInput } from "../TagInput";
import { useNewTag } from "../useNewTag";
import { Panel } from "@/components/common/Panel";

export interface TagsPanelProps {
  project: Project;
}

export function TagsPanel({ project }: TagsPanelProps) {
  const add = useAddTag();
  const remove = useRemoveTag();
  const { value, problem, onChange, submit } = useNewTag((tag) => {
    add.mutate({ ids: [project.id], tag });
  });

  return (
    <Panel title="Tags">
      {project.tags.length > 0 ? (
        <ul aria-label="Tags" className="flex flex-wrap gap-1">
          {project.tags.map((tag) => (
            <li key={tag} className="inline-flex max-w-full">
              <TagChip tag={tag}>
                <button
                  type="button"
                  title="Remove tag"
                  aria-label={`Remove tag ${tag}`}
                  className="flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => {
                    remove.mutate({ id: project.id, tag });
                  }}
                >
                  <X className="size-3" aria-hidden />
                </button>
              </TagChip>
            </li>
          ))}
        </ul>
      ) : null}
      <TagInput value={value} onChange={onChange} problem={problem} onEnter={submit} />
    </Panel>
  );
}
