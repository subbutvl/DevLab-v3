import { BUCKETS, type Bucket } from "@/core/health/triage";
import { cn } from "@/lib/utils";
import { BUCKET_DOTS, BUCKET_HINTS, BUCKET_LABELS } from "./triageLabels";

export interface TriageSummaryProps {
  counts: Record<Bucket, number>;
  missing: number;
  /** The buckets that filter the list; none shows all. */
  selected: readonly Bucket[];
  onToggle: (bucket: Bucket) => void;
}

/** The four buckets with their counts. Each one filters the list. */
export function TriageSummary({ counts, missing, selected, onToggle }: TriageSummaryProps) {
  return (
    <div role="group" aria-label="Buckets" className="flex flex-wrap items-stretch gap-2 px-4 pt-3">
      {BUCKETS.map((bucket) => {
        const on = selected.includes(bucket);
        return (
          <button
            key={bucket}
            type="button"
            aria-pressed={on}
            title={BUCKET_HINTS[bucket]}
            className={cn(
              "flex min-w-32 flex-1 flex-col items-start rounded-md border px-3 py-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
              on && "border-foreground bg-accent",
            )}
            onClick={() => {
              onToggle(bucket);
            }}
          >
            <span className="flex items-center gap-1.5 text-small font-medium">
              <span aria-hidden className={cn("size-2 rounded-full", BUCKET_DOTS[bucket])} />
              {BUCKET_LABELS[bucket]}
            </span>
            <span className="text-display tabular-nums">{counts[bucket]}</span>
            <span className="sr-only">{BUCKET_HINTS[bucket]}</span>
          </button>
        );
      })}
      {missing > 0 ? (
        <p className="self-end pb-2 text-caption text-muted-foreground">
          {missing} missing, not counted
        </p>
      ) : null}
    </div>
  );
}
