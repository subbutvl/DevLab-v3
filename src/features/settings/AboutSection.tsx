import { useQuery } from "@tanstack/react-query";
import { getAppVersion } from "@/lib/ipc/app";
import { queryKeys } from "@/lib/queryKeys";
import { SettingRow } from "./SettingRow";

export function AboutSection() {
  const version = useQuery({ queryKey: queryKeys.app.version, queryFn: getAppVersion });

  return (
    <section aria-labelledby="settings-about" className="max-w-2xl">
      <h2 id="settings-about" className="mb-1 text-title">
        About
      </h2>
      <SettingRow label="Version">
        {version.isError ? (
          <span className="text-small text-destructive">
            Couldn't read the version: {version.error.message}
          </span>
        ) : (
          <span className="font-mono text-small text-muted-foreground tabular-nums">
            {version.isPending ? "…" : version.data}
          </span>
        )}
      </SettingRow>
    </section>
  );
}
