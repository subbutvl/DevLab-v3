import type { RuntimeRow, RuntimeState } from "@/core/health/dependencies";
import { formatDate } from "@/lib/utils/format";

const RUNTIME_TEXT: Record<RuntimeState, string> = {
  ended: "text-rose-700 dark:text-rose-400",
  ending: "text-amber-700 dark:text-amber-400",
  supported: "",
  unknown: "text-muted-foreground",
};

function runtimeText(runtime: RuntimeRow): string {
  const date = runtime.supportEnds === null ? null : formatDate(runtime.supportEnds);
  switch (runtime.state) {
    case "ended":
      return `${runtime.label}: support ended ${date ?? ""}`;
    case "ending":
      return `${runtime.label}: support ends ${date ?? ""}`;
    case "supported":
      return `${runtime.label}: supported until ${date ?? ""}`;
    case "unknown":
      return `${runtime.label}: unknown`;
  }
}

/** Each runtime with when its support ends, in red or amber when it has or soon will. */
export function Runtimes({ runtimes }: { runtimes: readonly RuntimeRow[] }) {
  if (runtimes.length === 0) return <span className="text-muted-foreground">–</span>;
  return (
    <ul className="flex flex-col gap-0.5">
      {runtimes.map((runtime) => (
        <li key={runtime.label} className={RUNTIME_TEXT[runtime.state]}>
          {runtimeText(runtime)}
        </li>
      ))}
    </ul>
  );
}
