import { HardDrive, Square } from "lucide-react";
import { FlagBadge } from "@/components/common/FlagBadge";
import { Fact, Panel } from "@/components/common/Panel";
import { Button } from "@/components/ui/button";
import type { SizeRow } from "@/core/health/sizes";
import type { Project } from "@/core/types";
import { formatBytes, formatRelativeTime } from "@/lib/utils/format";

export interface ProjectDiskPanelProps {
  row: SizeRow<Project>;
  /** Measuring or cleaning up is running. */
  busy: boolean;
  measuring: boolean;
  onMeasure: () => void;
  onCancel: () => void;
}

/** How much space the project and its build folders take, as last measured. */
export function ProjectDiskPanel({
  row,
  busy,
  measuring,
  onMeasure,
  onCancel,
}: ProjectDiskPanelProps) {
  const { size } = row;
  return (
    <Panel
      title="Disk usage"
      meta={
        measuring ? (
          <Button variant="outline" size="xs" onClick={onCancel}>
            <Square aria-hidden />
            Cancel
          </Button>
        ) : (
          <Button
            variant="outline"
            size="xs"
            aria-disabled={busy}
            onClick={() => {
              if (!busy) onMeasure();
            }}
          >
            <HardDrive aria-hidden />
            {size === null ? "Measure" : "Measure again"}
          </Button>
        )
      }
    >
      {measuring ? (
        <p role="status" className="text-small text-muted-foreground">
          Measuring…
        </p>
      ) : null}
      {size === null ? (
        <p className="text-small text-muted-foreground">
          Not measured yet. Measuring only reads the folder; nothing changes.
        </p>
      ) : (
        <dl className="flex flex-col">
          <Fact label="Total">
            <span className="tabular-nums">{formatBytes(size.totalBytes)}</span>
            <span className="text-muted-foreground tabular-nums">
              · {size.files.toLocaleString()} files
            </span>
          </Fact>
          <Fact label="Build folders">
            <span className="tabular-nums">{formatBytes(row.artifactBytes)}</span>
            <span className="text-muted-foreground">· what a cleanup could free</span>
          </Fact>
          <Fact label="Measured">
            {formatRelativeTime(size.measuredAt)}
            {row.old ? (
              <FlagBadge
                label="Old"
                tone="warning"
                description="The project changed or was scanned after it was measured."
              />
            ) : null}
            {row.incomplete ? (
              <FlagBadge
                label="Incomplete"
                tone="warning"
                description={
                  size.truncated
                    ? "It has too many files, so measuring stopped early."
                    : "Some folders or files couldn't be read."
                }
              />
            ) : null}
          </Fact>
          {size.links > 0 ? (
            <Fact label="Links">
              <span className="text-muted-foreground">
                {size.links.toLocaleString()}, counted as links: what they point to isn&apos;t
                counted.
              </span>
            </Fact>
          ) : null}
        </dl>
      )}
    </Panel>
  );
}
