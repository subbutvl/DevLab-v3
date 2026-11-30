import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LaunchApp } from "@/core/apps";

export interface AppRowProps {
  app: LaunchApp;
  /** It's the default. */
  selected: boolean;
  onSelect: () => void;
  /** Only offered for custom programs. */
  onRemove: () => void;
}

export function AppRow({ app, selected, onSelect, onRemove }: AppRowProps) {
  return (
    <div className="flex min-h-10 items-center gap-2 pr-1 pl-3">
      <label className="flex min-w-0 flex-1 items-center gap-2 py-1.5 has-disabled:text-muted-foreground">
        <input
          type="radio"
          name={`default-${app.kind}`}
          className="accent-primary"
          checked={selected}
          disabled={!app.installed}
          aria-label={app.label}
          onChange={onSelect}
        />
        <span className="shrink-0 text-body">{app.label}</span>
        {app.command ? (
          <span
            className="min-w-0 flex-1 truncate pr-2 text-right font-mono text-caption text-muted-foreground"
            title={app.command}
          >
            {app.command}
          </span>
        ) : null}
      </label>
      {app.installed ? null : (
        <span className="shrink-0 pr-2 text-small text-muted-foreground">Not installed</span>
      )}
      {app.custom ? (
        <Button
          variant="ghost"
          size="icon-xs"
          title="Remove"
          aria-label={`Remove ${app.label}`}
          onClick={onRemove}
        >
          <Trash2 aria-hidden />
        </Button>
      ) : null}
    </div>
  );
}
