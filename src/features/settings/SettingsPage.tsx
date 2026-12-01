import { Link } from "@tanstack/react-router";
import { PageHeader } from "@/components/common/PageHeader";
import { AboutSection } from "./AboutSection";
import { ActivitySection } from "./ActivitySection";
import { AppsSection } from "./AppsSection";
import { GeneralSection } from "./GeneralSection";
import { GitSection } from "./GitSection";
import { NewProjectsSection } from "./NewProjectsSection";
import { ScanRootsSection } from "./ScanRootsSection";
import { SETTINGS_SECTIONS, type SettingsSectionId } from "./sections";

export interface SettingsPageProps {
  section: SettingsSectionId;
}

const CONTENT: Record<SettingsSectionId, () => React.JSX.Element> = {
  general: GeneralSection,
  roots: ScanRootsSection,
  apps: AppsSection,
  git: GitSection,
  "new-projects": NewProjectsSection,
  activity: ActivitySection,
  about: AboutSection,
};

export function SettingsPage({ section }: SettingsPageProps) {
  const Content = CONTENT[section];

  return (
    <>
      <PageHeader title="Settings" />
      <div className="flex min-h-0 flex-1">
        <nav aria-label="Settings sections" className="flex w-44 shrink-0 flex-col gap-0.5 p-2">
          {SETTINGS_SECTIONS.map((item) => (
            <Link
              key={item.id}
              to="/settings/$section"
              params={{ section: item.id }}
              className="flex h-7 items-center rounded-md px-2 text-body text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              activeProps={{ className: "bg-muted font-medium text-foreground" }}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="min-w-0 flex-1 overflow-auto border-l p-4">
          <Content />
        </div>
      </div>
    </>
  );
}
