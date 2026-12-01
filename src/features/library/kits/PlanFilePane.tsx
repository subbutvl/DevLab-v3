import { CircleAlert, KeyRound } from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { SegmentedControl } from "@/components/common/SegmentedControl";
import { Button } from "@/components/ui/button";
import type { Choice, PlanFile, ReadyFile } from "@/core/kits/plan";
import { TextFile } from "@/features/files";
import { SideBySide } from "../SideBySide";

export interface PlanFilePaneProps {
  /** Give each file its own `key`. */
  file: PlanFile;
  choice: Choice | null;
  /** The user asked to see these MCP settings. */
  shown: boolean;
  onShow: () => void;
  onChoose: (choice: Choice) => void;
}

/** One file of a kit: what would be written, and the choice for it. */
export function PlanFilePane({ file, choice, shown, onShow, onChoose }: PlanFilePaneProps) {
  let body: ReactNode;
  let controls: ReactNode = null;
  if (file.status === "blocked") {
    body = <EmptyState icon={CircleAlert} title="Can't be applied" hint={file.problem} />;
  } else if (file.isMcp && !shown) {
    body = (
      <EmptyState
        icon={KeyRound}
        title="This file can contain keys"
        hint="MCP settings can also start programs. Look at them before you choose what to do."
        action={<Button onClick={onShow}>Show</Button>}
      />
    );
  } else {
    controls = <Choices file={file} choice={choice} onChoose={onChoose} />;
    body = <Contents file={file} choice={choice} onChoose={onChoose} />;
  }

  return (
    <section aria-label="File" className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-11 flex-wrap items-center gap-2 border-b px-3 py-1.5">
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-mono text-small" title={file.path}>
            {file.path || "(no path)"}
          </h3>
          <p
            className="truncate text-caption text-muted-foreground"
            title={`${file.entry.itemId}/${file.entry.file}`}
          >
            From {file.entry.itemId}/{file.entry.file}
          </p>
        </div>
        {controls}
      </div>
      {file.status !== "blocked" && file.left.length > 0 ? (
        <p className="border-b px-3 py-1.5 text-caption wrap-anywhere text-amber-800 dark:text-amber-400">
          These placeholders stay in the file: {file.left.join(", ")}
        </p>
      ) : null}
      {body}
    </section>
  );
}

interface ReadyProps {
  file: ReadyFile;
  choice: Choice | null;
  onChoose: (choice: Choice) => void;
}

function Choices({ file, choice, onChoose }: ReadyProps) {
  const applyLabel = { new: "Create", same: "Include", conflict: "Overwrite" }[file.status];
  return (
    <SegmentedControl<Choice["type"] | "none">
      label={`What to do with ${file.path}`}
      options={[
        { value: "skip", label: "Skip" },
        { value: "apply", label: applyLabel },
        ...(file.status === "conflict" ? [{ value: "merge" as const, label: "Merge" }] : []),
      ]}
      value={choice?.type ?? "none"}
      onChange={(type) => {
        if (type === "none" || type === choice?.type) return;
        // Merging starts with the project's own text, so nothing in it is lost by accident.
        if (type === "merge") onChoose({ type, text: file.existing?.text ?? file.text });
        else onChoose({ type });
      }}
    />
  );
}

function Contents({ file, choice, onChoose }: ReadyProps) {
  const readOnly = (
    <div className="min-h-0 flex-1 overflow-auto">
      <TextFile
        file={file.path}
        text={file.text}
        view="source"
        onChange={undefined}
        onOpenFile={() => undefined} // only rendered Markdown has links
      />
    </div>
  );
  if (file.status !== "conflict" || file.existing === null) return readOnly;
  return (
    <>
      <div className="grid grid-cols-2 border-b text-caption text-muted-foreground">
        <p className="border-r px-3 py-1">Now in the project</p>
        <p className="px-3 py-1">From the library</p>
      </div>
      <SideBySide left={file.existing.text} right={file.text} label={`Changes in ${file.path}`} />
      {choice?.type === "merge" ? (
        <div className="flex min-h-0 flex-1 flex-col border-t">
          <p className="border-b px-3 py-1 text-caption text-muted-foreground">
            Your merged version. It starts with the project&apos;s text.
          </p>
          <div className="min-h-0 flex-1 overflow-auto">
            <TextFile
              file={file.path}
              text={choice.text}
              view="source"
              onChange={(text) => {
                onChoose({ type: "merge", text });
              }}
              onOpenFile={() => undefined}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
