import { useState, type SyntheticEvent } from "react";
import { toast } from "sonner";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  DEFAULT_ACTIVITY_SETTINGS,
  MAX_THRESHOLD_DAYS,
  validateThresholds,
  type StatusThresholds,
} from "@/core/activity/status";
import { useActivitySettings } from "@/features/activity";
import { SettingRow } from "@/components/common/SettingRow";

const FIELDS = [
  { key: "active", label: "Active", description: "Last activity less than this long ago." },
  { key: "recent", label: "Recent", description: "Less than this long ago." },
  {
    key: "dormant",
    label: "Dormant",
    description: "Less than this long ago. Anything older is Stale.",
  },
] as const;

/** Status thresholds and background refresh (SPEC-phase-1.md §10). */
export function ActivitySection() {
  const { query, save } = useActivitySettings();

  if (query.isError) {
    return (
      <ErrorPanel
        title="Couldn't load the activity settings"
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    );
  }
  if (!query.data) return <p className="text-small text-muted-foreground">Loading…</p>;
  const { thresholds, backgroundRefresh } = query.data;

  return (
    <section aria-labelledby="settings-activity" className="max-w-2xl">
      <h2 id="settings-activity" className="mb-1 text-title">
        Activity
      </h2>
      <SettingRow
        label="Refresh in the background"
        description="Update git and activity when DevLab starts and when you return to it, at most every 5 minutes. This runs git in each of your projects. The open project also updates when its files change."
        controlId="background-refresh"
      >
        <Checkbox
          id="background-refresh"
          checked={backgroundRefresh}
          disabled={save.isPending}
          onCheckedChange={(checked) => {
            save.mutate({ backgroundRefresh: checked === true });
          }}
        />
      </SettingRow>
      <ThresholdsForm
        // Start again from the saved values when they change.
        key={JSON.stringify(thresholds)}
        saved={thresholds}
        isSaving={save.isPending}
        onSave={(next) => {
          save.mutate(
            { thresholds: next },
            { onSuccess: () => toast.success("Status settings saved") },
          );
        }}
      />
    </section>
  );
}

interface ThresholdsFormProps {
  saved: StatusThresholds;
  isSaving: boolean;
  onSave: (thresholds: StatusThresholds) => void;
}

function toText({ active, recent, dormant }: StatusThresholds) {
  return { active: String(active), recent: String(recent), dormant: String(dormant) };
}

/** An empty field isn't 0. */
function toDays(text: string): number {
  return text.trim() === "" ? Number.NaN : Number(text);
}

function ThresholdsForm({ saved, isSaving, onSave }: ThresholdsFormProps) {
  const [text, setText] = useState(() => toText(saved));
  const thresholds: StatusThresholds = {
    active: toDays(text.active),
    recent: toDays(text.recent),
    dormant: toDays(text.dormant),
  };
  const problem = validateThresholds(thresholds);
  const isChanged = FIELDS.some(({ key }) => thresholds[key] !== saved[key]);

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (problem === null && isChanged) onSave(thresholds);
  };

  return (
    <form onSubmit={submit} noValidate>
      {FIELDS.map(({ key, label, description }) => (
        <SettingRow
          key={key}
          label={label}
          description={description}
          controlId={`threshold-${key}`}
        >
          <div className="flex items-center gap-2 text-small">
            <Input
              id={`threshold-${key}`}
              type="number"
              min={1}
              max={MAX_THRESHOLD_DAYS}
              className="w-20 text-right tabular-nums"
              value={text[key]}
              aria-invalid={problem !== null}
              aria-describedby={problem ? "threshold-problem" : undefined}
              onChange={(event) => {
                setText({ ...text, [key]: event.target.value });
              }}
            />
            days
          </div>
        </SettingRow>
      ))}
      <div className="flex items-center justify-end gap-1.5 pt-3">
        {problem ? (
          <p id="threshold-problem" role="alert" className="mr-auto text-small text-destructive">
            {problem}
          </p>
        ) : null}
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setText(toText(DEFAULT_ACTIVITY_SETTINGS.thresholds));
          }}
        >
          Use defaults
        </Button>
        <Button type="submit" disabled={problem !== null || !isChanged || isSaving}>
          Save
        </Button>
      </div>
    </form>
  );
}
