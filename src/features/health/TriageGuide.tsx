import { ChevronRight } from "lucide-react";
import { BUCKETS, FINDING_WEIGHTS, FINDINGS } from "@/core/health/triage";
import { cn } from "@/lib/utils";
import {
  BUCKET_DOTS,
  BUCKET_HINTS,
  BUCKET_LABELS,
  FINDING_HINTS,
  FINDING_NAMES,
} from "./triageLabels";

export interface TriageGuideProps {
  /** Starts open, such as on a project's page. */
  open?: boolean;
  className?: string;
}

/** What the buckets, the findings and the score mean (SPEC-phase-7.md §7). */
export function TriageGuide({ open = false, className }: TriageGuideProps) {
  return (
    <details open={open} className={cn("group rounded-md border text-small", className)}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md px-3 py-2 font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight
          aria-hidden
          className="size-4 text-muted-foreground transition-transform group-open:rotate-90"
        />
        What “at risk” and the score mean
      </summary>
      <div className="flex flex-col gap-3 px-3 pb-3">
        <p>
          Triage asks one question: what would be lost if this project&apos;s folder were gone? Work
          that exists only on this computer, such as commits that no remote has, is at risk. It uses
          git as of the last activity refresh, and changes nothing.
        </p>
        <div>
          <h3 className="font-medium">Buckets</h3>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            {BUCKETS.map((bucket) => (
              <div key={bucket} className="contents">
                <dt className="flex items-center gap-1.5 whitespace-nowrap">
                  <span aria-hidden className={cn("size-2 rounded-full", BUCKET_DOTS[bucket])} />
                  {BUCKET_LABELS[bucket]}
                </dt>
                <dd className="text-muted-foreground">{BUCKET_HINTS[bucket]}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-1 text-muted-foreground">
            “Lately” follows the activity thresholds in Settings: active and recent projects are
            worked on lately; dormant and stale ones aren&apos;t.
          </p>
        </div>
        <div>
          <h3 className="font-medium">Score</h3>
          <p className="text-muted-foreground">
            It starts at 100 and each finding takes points off, down to 0. 100 means nothing exists
            only here; the lower it is, the more could be lost. Sort by score to see the riskiest
            projects first.
          </p>
          <table className="mt-1 w-full">
            <caption className="sr-only">Points off for each finding</caption>
            <thead className="text-left text-caption text-muted-foreground">
              <tr>
                <th scope="col" className="py-0.5 pr-3 font-medium">
                  Finding
                </th>
                <th scope="col" className="py-0.5 pr-3 font-medium">
                  Means
                </th>
                <th scope="col" className="py-0.5 text-right font-medium">
                  Points off
                </th>
              </tr>
            </thead>
            <tbody>
              {FINDINGS.map((finding) => (
                <tr key={finding} className="align-top">
                  <th scope="row" className="py-0.5 pr-3 text-left font-normal whitespace-nowrap">
                    {FINDING_NAMES[finding]}
                  </th>
                  <td className="py-0.5 pr-3 text-muted-foreground">{FINDING_HINTS[finding]}</td>
                  <td className="py-0.5 text-right tabular-nums">−{FINDING_WEIGHTS[finding]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </details>
  );
}
