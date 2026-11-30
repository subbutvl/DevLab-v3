import type { SyntheticEvent } from "react";
import { AffectedList } from "@/components/common/AffectedList";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Project } from "@/core/types";
import { pluralize } from "@/lib/utils/format";
import { TagInput } from "./TagInput";
import { useNewTag } from "./useNewTag";

export interface AddTagDialogProps {
  projects: Project[];
  onConfirm: (tag: string) => void;
  onClose: () => void;
}

/** Adds one tag to several projects. Mount it to open it. */
export function AddTagDialog({ projects, onConfirm, onClose }: AddTagDialogProps) {
  const { value, problem, onChange, submit } = useNewTag(onConfirm);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-105">
        <form
          className="flex flex-col gap-4"
          onSubmit={(event: SyntheticEvent) => {
            event.preventDefault();
            submit();
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-title">
              Add a tag to {pluralize(projects.length, "project")}
            </DialogTitle>
            <DialogDescription className="text-small">
              Their other tags stay. You can search for tags on the dashboard.
            </DialogDescription>
          </DialogHeader>
          <TagInput value={value} onChange={onChange} problem={problem} />
          <AffectedList label="Projects to tag" names={projects.map((project) => project.name)} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Add tag</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
