import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Project } from "@/core/types";
import { cn } from "@/lib/utils";

export interface FavoriteButtonProps {
  project: Project;
  onToggle: () => void;
  size?: "icon-xs" | "icon-sm";
  tabIndex?: number;
}

export function FavoriteButton(props: FavoriteButtonProps) {
  const { project, onToggle, size = "icon-xs", tabIndex } = props;
  return (
    <Button
      variant="ghost"
      size={size}
      tabIndex={tabIndex}
      aria-pressed={project.favorite}
      aria-label={`Favorite ${project.name}`}
      title={project.favorite ? "Remove from favorites" : "Add to favorites"}
      onClick={onToggle}
    >
      <Star
        aria-hidden
        className={cn(project.favorite ? "fill-current" : "text-muted-foreground")}
      />
    </Button>
  );
}
