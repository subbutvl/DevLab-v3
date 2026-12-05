export interface Migration {
  version: number;
  name: string;
  sql: string;
}

/**
 * Numbered migrations, applied in order at startup. Never edit a shipped migration;
 * add a new one (AGENTS.md → Where code goes).
 */
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: "initial",
    sql: `
CREATE TABLE workspaces (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  color       TEXT NOT NULL,
  sort_order  INTEGER NOT NULL,
  created_at  TEXT NOT NULL
);

-- Metadata for roots in Rust's roots.json allowlist; same ids.
CREATE TABLE scan_roots (
  id               TEXT PRIMARY KEY,
  path             TEXT NOT NULL,
  max_depth        INTEGER NOT NULL DEFAULT 4,
  last_scanned_at  TEXT,
  added_at         TEXT NOT NULL
);

CREATE TABLE projects (
  id               TEXT PRIMARY KEY,
  path             TEXT NOT NULL UNIQUE,
  root_id          TEXT,               -- null once its scan root is removed
  workspace_id     TEXT NOT NULL REFERENCES workspaces(id),
  name             TEXT NOT NULL,
  description      TEXT NOT NULL DEFAULT '',
  primary_stack    TEXT,
  has_git          INTEGER NOT NULL DEFAULT 0,
  dir_modified_at  TEXT,
  artifacts        TEXT NOT NULL DEFAULT '[]',   -- JSON ArtifactDir[]
  favorite         INTEGER NOT NULL DEFAULT 0,
  pinned           INTEGER NOT NULL DEFAULT 0,
  notes            TEXT NOT NULL DEFAULT '',
  missing          INTEGER NOT NULL DEFAULT 0,
  is_new           INTEGER NOT NULL DEFAULT 0,
  added_at         TEXT NOT NULL,
  scanned_at       TEXT NOT NULL
);
CREATE INDEX projects_workspace ON projects(workspace_id);
CREATE INDEX projects_root ON projects(root_id);

CREATE TABLE project_stacks (
  project_id           TEXT NOT NULL REFERENCES projects(id),
  position             INTEGER NOT NULL,
  stack                TEXT NOT NULL,
  root                 TEXT NOT NULL,
  framework            TEXT,
  language             TEXT NOT NULL,
  package_manager      TEXT,
  manifest_name        TEXT,
  manifest_description TEXT,
  version              TEXT,
  target_framework     TEXT,
  monorepo             INTEGER NOT NULL DEFAULT 0,
  scripts              TEXT NOT NULL DEFAULT '{}',  -- JSON Record<string, string>
  dependencies         TEXT NOT NULL DEFAULT '[]',  -- JSON Dependency[]
  PRIMARY KEY (project_id, position)
);

CREATE TABLE project_tags (
  project_id  TEXT NOT NULL REFERENCES projects(id),
  tag         TEXT NOT NULL COLLATE NOCASE,
  PRIMARY KEY (project_id, tag)
);

CREATE TABLE settings (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL   -- JSON
);
`,
  },
  {
    version: 2,
    name: "project-activity",
    sql: `
ALTER TABLE projects ADD COLUMN git TEXT;              -- JSON GitSummary, or null
ALTER TABLE projects ADD COLUMN git_error TEXT;
ALTER TABLE projects ADD COLUMN last_activity_at TEXT;
ALTER TABLE projects ADD COLUMN activity_source TEXT;  -- 'git', 'files' or null
`,
  },
  {
    version: 3,
    name: "project-editor",
    sql: `
ALTER TABLE projects ADD COLUMN editor_id TEXT;  -- null = the default editor
`,
  },
  {
    version: 4,
    name: "project-last-opened",
    sql: `
ALTER TABLE projects ADD COLUMN last_opened_at TEXT;
`,
  },
  {
    version: 5,
    name: "stack-presets",
    sql: `
-- The user's own presets for new projects: only ids of choices (SPEC-phase-5.md §5.6).
CREATE TABLE stack_presets (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  choices     TEXT NOT NULL,  -- JSON array of choice ids
  created_at  TEXT NOT NULL
);
`,
  },
  {
    version: 6,
    name: "project-sizes",
    sql: `
-- The last measured disk size of each project (SPEC-phase-7.md §4).
CREATE TABLE project_sizes (
  project_id   TEXT PRIMARY KEY REFERENCES projects(id),
  total_bytes  INTEGER NOT NULL,
  files        INTEGER NOT NULL,
  artifacts    TEXT NOT NULL,     -- JSON array of { path, bytes }
  unreadable   INTEGER NOT NULL,
  links        INTEGER NOT NULL,
  truncated    INTEGER NOT NULL,  -- 0 or 1
  measured_at  TEXT NOT NULL
);
`,
  },
  {
    version: 7,
    name: "project-archive",
    sql: `
-- Archived by the user (SPEC-phase-7.md §8). All null when the project isn't archived.
ALTER TABLE projects ADD COLUMN archived_at TEXT;
ALTER TABLE projects ADD COLUMN archive_kind TEXT;  -- 'marked', 'moved' or 'zipped'
ALTER TABLE projects ADD COLUMN archive_path TEXT;  -- the zip; null when only marked or moved
`,
  },
  {
    version: 8,
    name: "dependency-checks",
    sql: `
-- The runtime version a stack asks for, as written (SPEC-phase-7.md §9). Read at the next scan.
ALTER TABLE project_stacks ADD COLUMN runtime_version TEXT;

-- The last dependency check of each stack, only after the user asked (ADR-0014).
CREATE TABLE dependency_checks (
  project_id  TEXT NOT NULL REFERENCES projects(id),
  root        TEXT NOT NULL,  -- the stack's folder, relative to the project
  stack       TEXT NOT NULL,
  checked_at  TEXT NOT NULL,
  report      TEXT NOT NULL,  -- JSON DependencyReport
  PRIMARY KEY (project_id, root, stack)
);
`,
  },
  {
    version: 9,
    name: "project-runs",
    sql: `
-- The last build and the last test of each stack, only after the user asked (ADR-0015).
CREATE TABLE project_runs (
  project_id    TEXT NOT NULL REFERENCES projects(id),
  root          TEXT NOT NULL,  -- the stack's folder, relative to the project
  stack         TEXT NOT NULL,
  kind          TEXT NOT NULL,  -- 'build' or 'test'
  command_line  TEXT NOT NULL,
  started_at    TEXT NOT NULL,
  duration_ms   INTEGER,
  outcome       TEXT NOT NULL,  -- 'passed', 'failed', 'stopped', 'timed-out' or 'error'
  exit_code     INTEGER,
  output        TEXT NOT NULL,  -- JSON array of the last lines
  PRIMARY KEY (project_id, root, stack, kind)
);
`,
  },
];
