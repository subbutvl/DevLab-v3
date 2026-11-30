import { Plus, RotateCcw } from "lucide-react";
import { useState } from "react";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Button } from "@/components/ui/button";
import { resolveApp, type AppKind, type LaunchApp } from "@/core/apps";
import { useApps, useRemoveCustomApp } from "@/features/launch";
import { usePreferences } from "@/features/preferences";
import { AddAppDialog } from "./AddAppDialog";
import { AppRow } from "./AppRow";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";

const GROUPS = [
  { kind: "editor", title: "Default editor", add: "Add editor…" },
  { kind: "terminal", title: "Default terminal", add: "Add terminal…" },
] as const satisfies readonly { kind: AppKind; title: string; add: string }[];

/** Default apps, what was found, and custom programs (SPEC-phase-1.md §9, §10). */
export function AppsSection() {
  const apps = useApps({ checkAgain: true });
  const { query: preferencesQuery, preferences, save } = usePreferences();
  const remove = useRemoveCustomApp();
  const [adding, setAdding] = useState<AppKind | null>(null);
  const [removing, setRemoving] = useState<LaunchApp | null>(null);

  if (apps.isError) {
    return (
      <ErrorPanel
        title="Couldn't look for apps"
        error={apps.error}
        onRetry={() => void apps.refetch()}
      />
    );
  }
  if (preferencesQuery.isError) {
    return (
      <ErrorPanel
        title="Couldn't load the settings"
        error={preferencesQuery.error}
        onRetry={() => void preferencesQuery.refetch()}
      />
    );
  }
  if (!apps.data || !preferencesQuery.data) {
    return <p className="text-small text-muted-foreground">Looking for apps…</p>;
  }
  const list = apps.data;

  const defaultIds = {
    editor: preferences.defaultEditorId,
    terminal: preferences.defaultTerminalId,
  };
  const setDefault = (kind: AppKind, id: string) => {
    save.mutate(kind === "editor" ? { defaultEditorId: id } : { defaultTerminalId: id });
  };

  return (
    <section aria-labelledby="settings-apps" className="flex max-w-2xl flex-col gap-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="settings-apps" className="text-title">
            Apps
          </h2>
          <p className="text-small text-muted-foreground">
            Used to open projects. Choose another editor for one project with "Open with…" in its
            menu.
          </p>
        </div>
        <Button variant="outline" disabled={apps.isFetching} onClick={() => void apps.refetch()}>
          <RotateCcw aria-hidden />
          Check again
        </Button>
      </div>

      {GROUPS.map(({ kind, title, add }) => {
        const selected = resolveApp(list, kind, [defaultIds[kind]]);
        return (
          <fieldset key={kind} className="flex flex-col gap-2">
            <legend className="mb-2 text-small font-medium">{title}</legend>
            <div className="divide-y rounded-md border">
              {list
                .filter((app) => app.kind === kind)
                .map((app) => (
                  <AppRow
                    key={app.id}
                    app={app}
                    selected={app.id === selected?.id}
                    onSelect={() => {
                      setDefault(kind, app.id);
                    }}
                    onRemove={() => {
                      setRemoving(app);
                    }}
                  />
                ))}
            </div>
            <div>
              <Button
                variant="outline"
                onClick={() => {
                  setAdding(kind);
                }}
              >
                <Plus aria-hidden />
                {add}
              </Button>
            </div>
          </fieldset>
        );
      })}

      {adding ? (
        <AddAppDialog
          kind={adding}
          onClose={() => {
            setAdding(null);
          }}
        />
      ) : null}
      {removing ? (
        <ConfirmDialog
          title={`Remove ${removing.label} from DevLab?`}
          confirmLabel="Remove"
          onClose={() => {
            setRemoving(null);
          }}
          onConfirm={() => {
            remove.mutate(removing.id);
          }}
        >
          <span className="font-mono break-all text-foreground">{removing.command}</span>
          <span>
            DevLab can no longer start this program. The program itself isn't removed. Projects that
            use it open in the default app.
          </span>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
