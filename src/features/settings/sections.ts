/**
 * Settings sections (SPEC-phase-1.md §10). Sections join this list in the milestone that
 * implements them: Apps (M7).
 */
export const SETTINGS_SECTIONS = [
  { id: "general", label: "General" },
  { id: "roots", label: "Scan roots" },
  { id: "activity", label: "Activity" },
  { id: "about", label: "About" },
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]["id"];

export const DEFAULT_SETTINGS_SECTION: SettingsSectionId = "general";

export function isSettingsSection(value: string): value is SettingsSectionId {
  return SETTINGS_SECTIONS.some((section) => section.id === value);
}
