import { FolderInput, Star, Tag, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { pluralize } from "@/lib/utils/format";

export interface SelectionBarProps {
  count: number;
  /** All of them are favorites already. */
  allFavorites: boolean;
  onFavorite: () => void;
  onAddTag: () => void;
  onMove: () => void;
  onRemove: () => void;
  onClear: () => void;
}

/** Bulk actions. */
export function SelectionBar(props: SelectionBarProps) {
  const { count, allFavorites, onFavorite, onAddTag, onMove, onRemove, onClear } = props;
  return (
    <div
      role="toolbar"
      aria-label="Selected projects"
      className="flex items-center gap-1.5 border-b bg-muted/60 px-4 py-1.5"
    >
      <span role="status" className="mr-2 text-small font-medium tabular-nums">
        {pluralize(count, "project")} selected
      </span>
      <Button variant="outline" onClick={onMove}>
        <FolderInput aria-hidden />
        Move to…
      </Button>
      <Button variant="outline" onClick={onAddTag}>
        <Tag aria-hidden />
        Add tag…
      </Button>
      <Button variant="outline" onClick={onFavorite}>
        <Star aria-hidden />
        {allFavorites ? "Remove from favorites" : "Favorite"}
      </Button>
      <Button variant="outline" onClick={onRemove}>
        <Trash2 aria-hidden />
        Remove from DevLab…
      </Button>
      <Button variant="ghost" className="ml-auto" onClick={onClear}>
        <X aria-hidden />
        Clear selection
      </Button>
    </div>
  );
}
