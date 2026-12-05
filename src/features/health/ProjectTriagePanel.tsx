import { Panel } from "@/components/common/Panel";
import { statusFor } from "@/core/activity/status";
import { FINDING_WEIGHTS, triage } from "@/core/health/triage";
import type { Project } from "@/core/types";
import { useActivitySettings } from "@/features/activity";
import { useNow } from "@/lib/hooks/useNow";
import { cn } from "@/lib/utils";
import { TriageGuide } from "./TriageGuide";
import {
  BUCKET_DOTS,
  BUCKET_HINTS,
  BUCKET_LABELS,
  FINDING_HINTS,
  findingLabel,
} from "./triageLabels";

export interface ProjectTriagePanelProps {
  project: Project;
}

/** One project's bucket and score, and how the score was worked out. */
export function ProjectTriagePanel({ project }: ProjectTriagePanelProps) {
  const { settings } = useActivitySettings();
  const now = useNow();
  const [row] = triage([project], (p) =>
    statusFor(p.lastActivityAt, settings.thresholds, now),
  ).rows;

  if (!row) {
    return (
      <Panel title="Triage">
        <p className="text-small text-muted-foreground">
          The folder is missing, so DevLab can&apos;t say what exists only there.
        </p>
      </Panel>
    );
  }
  const { bucket, findings, score } = row;
  return (
    <Panel
      title="Triage"
      meta={
        score === null ? null : (
          <span className="text-small tabular-nums">
            Score <span className="font-medium">{score}</span>
            <span className="text-muted-foreground"> / 100</span>
          </span>
        )
      }
    >
      <p className="flex items-center gap-1.5 text-small">
        <span aria-hidden className={cn("size-2 rounded-full", BUCKET_DOTS[bucket])} />
        <span className="font-medium">{BUCKET_LABELS[bucket]}</span>
        <span className="text-muted-foreground">· {BUCKET_HINTS[bucket]}</span>
      </p>
      {bucket === "active" && findings.length > 0 ? (
        <p className="text-small text-muted-foreground">
          It isn&apos;t called at risk because it&apos;s worked on lately. Once it becomes dormant
          or stale, it will be, unless the work below is committed and pushed.
        </p>
      ) : bucket === "at-risk" && findings.every((f) => f === "git-unknown") ? (
        <p className="text-small text-muted-foreground">
          Possibly at risk: DevLab couldn&apos;t check git yet, so it doesn&apos;t know whether
          anything exists only here. Refresh the activity to find out.
        </p>
      ) : bucket === "at-risk" ? (
        <p className="text-small text-muted-foreground">
          At risk: if this folder were lost, the work below would be lost with it. Commit and push
          it to a remote to make the project safe.
        </p>
      ) : null}
      {score === null ? null : findings.length === 0 ? (
        <p className="text-small text-muted-foreground">
          Nothing exists only here: everything is committed and pushed. The score is 100.
        </p>
      ) : (
        <table className="w-full text-small">
          <caption className="sr-only">How the score is worked out</caption>
          <tbody>
            <tr className="text-muted-foreground">
              <th scope="row" className="py-0.5 text-left font-normal">
                Start
              </th>
              <td />
              <td className="py-0.5 text-right tabular-nums">100</td>
            </tr>
            {findings.map((finding) => (
              <tr key={finding} className="align-top">
                <th scope="row" className="py-0.5 pr-3 text-left font-medium whitespace-nowrap">
                  {findingLabel(finding, project.git)}
                </th>
                <td className="py-0.5 pr-3 text-muted-foreground">{FINDING_HINTS[finding]}</td>
                <td className="py-0.5 text-right tabular-nums">−{FINDING_WEIGHTS[finding]}</td>
              </tr>
            ))}
            <tr className="border-t">
              <th scope="row" className="py-0.5 text-left font-medium">
                Score
              </th>
              <td className="py-0.5 text-caption text-muted-foreground">
                {findings.reduce((sum, f) => sum + FINDING_WEIGHTS[f], 0) > 100
                  ? "It doesn't go below 0."
                  : null}
              </td>
              <td className="py-0.5 text-right font-medium tabular-nums">{score}</td>
            </tr>
          </tbody>
        </table>
      )}
      <TriageGuide />
    </Panel>
  );
}
