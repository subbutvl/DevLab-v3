import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { getAppVersion } from "@/lib/ipc/app";
import { getDataFolder, revealDataFolder } from "@/lib/ipc/data";
import { queryKeys } from "@/lib/queryKeys";
import { REVEAL_LABEL } from "@/lib/utils/platform";
import { toastError } from "@/lib/utils/toast";
import { ResetData } from "./ResetData";
import { SettingRow } from "@/components/common/SettingRow";

export function AboutSection() {
  const version = useQuery({ queryKey: queryKeys.app.version, queryFn: getAppVersion });
  const folder = useQuery({ queryKey: queryKeys.data.folder, queryFn: getDataFolder });

  return (
    <section aria-labelledby="settings-about" className="max-w-2xl">
      <h2 id="settings-about" className="mb-1 text-title">
        About
      </h2>
      <SettingRow label="Version">
        <QueryText query={version} />
      </SettingRow>
      <SettingRow
        label="Data folder"
        description="Where DevLab keeps its database and settings. To back them up, close DevLab and copy this folder."
      >
        <div className="flex max-w-80 items-center gap-2">
          <QueryText query={folder} />
          <Button
            variant="outline"
            onClick={() => {
              revealDataFolder().catch((error: unknown) => {
                toastError("Couldn't show the data folder", error);
              });
            }}
          >
            {REVEAL_LABEL}
          </Button>
        </div>
      </SettingRow>
      <ResetData />
    </section>
  );
}

function QueryText({ query }: { query: UseQueryResult<string> }) {
  if (query.isError) {
    return (
      <span className="text-small text-destructive">Couldn't load: {query.error.message}</span>
    );
  }
  return (
    <span
      className="truncate font-mono text-small text-muted-foreground tabular-nums"
      title={query.data}
    >
      {query.data ?? "…"}
    </span>
  );
}
