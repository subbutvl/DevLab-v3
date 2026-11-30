use super::*;
use crate::error::ErrorCode;
use std::fs;
use tempfile::TempDir;

fn raw(glob: &str, max_depth: usize) -> RawPattern {
    RawPattern {
        glob: glob.to_string(),
        max_depth,
    }
}

struct Project {
    _dir: TempDir,
    base: PathBuf,
    path: PathBuf,
}

impl Project {
    fn new(files: &[&str]) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let path = base.join("app");
        fs::create_dir(&path).unwrap();
        let project = Self {
            _dir: dir,
            base,
            path,
        };
        for file in files {
            project.write(file);
        }
        project
    }

    fn write(&self, file: &str) {
        let path = self.path.join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "text").unwrap();
    }

    fn find(&self, patterns: &[RawPattern]) -> Found {
        let skip = SkipDirs::new(&["node_modules".into(), "build".into(), "tmp*".into()]).unwrap();
        find(&self.path, &Patterns::new(patterns).unwrap(), &skip).unwrap()
    }

    fn paths(&self, patterns: &[RawPattern]) -> Vec<String> {
        let mut paths: Vec<_> = self
            .find(patterns)
            .files
            .into_iter()
            .map(|f| f.path)
            .collect();
        paths.sort();
        paths
    }
}

#[test]
fn finds_files_and_says_which_pattern_fits_first() {
    let project = Project::new(&["CLAUDE.md", "notes.md", ".cursor/rules/a/b.mdc"]);
    let found = project.find(&[
        raw(".cursor/rules/**/*.mdc", 8),
        raw("claude.MD", 0),
        raw("*.md", 0),
    ]);
    let files: Vec<_> = found
        .files
        .iter()
        .map(|f| (f.path.as_str(), f.pattern))
        .collect();
    // Files near the top come first.
    assert_eq!(
        files,
        [
            ("CLAUDE.md", 1),
            ("notes.md", 2),
            (".cursor/rules/a/b.mdc", 0)
        ]
    );
    assert!(!found.incomplete);
    assert_eq!(found.files[0].size_bytes, 4);
    assert!(found.files[0].modified_ms.unwrap() > 1_600_000_000_000);
}

#[test]
fn stars_match_names_and_folders() {
    let parts = |text: &str| text.split('/').map(str::to_string).collect::<Vec<_>>();
    let fit = |glob: &str, path: &str| fits(&parts(glob), &parts(path));
    for (glob, path) in [
        ("a/**", "a/b"),
        ("a/**", "a/b/c"),
        ("**/x.md", "x.md"),
        ("**/x.md", "a/b/x.md"),
        ("a/**/*.md", "a/x.md"),
        ("a/**/*.md", "a/b/c/x.md"),
        ("a/**/b/**/c", "a/b/b/c"),
        ("SPEC*.md", "spec-1.MD"),
        ("*/x", "a/x"),
    ] {
        assert!(fit(glob, path), "{glob} {path}");
    }
    for (glob, path) in [
        ("a/**", "a"),
        ("a/**", "b/c"),
        ("**/x.md", "a/x.txt"),
        ("a/**/*.md", "b/x.md"),
        ("*.md", "a/x.md"),
        ("*/x", "x"),
        ("*/x", "a/b/x"),
        ("x", "x/y"),
    ] {
        assert!(!fit(glob, path), "{glob} {path}");
    }
    let start = |glob: &str, path: &str| starts(&parts(glob), &parts(path));
    for (glob, folder) in [
        ("a/b/*.md", "a/b"),
        ("a/**/x", "a/q/r"),
        ("**/x", "a"),
        ("a/b/c", "a"),
    ] {
        assert!(start(glob, folder), "{glob} {folder}");
    }
    for (glob, folder) in [
        ("x.md", "x.md"),
        ("a/b/*.md", "a/c"),
        ("a/b", "a/b"),
        ("a/b", "c"),
    ] {
        assert!(!start(glob, folder), "{glob} {folder}");
    }
}

#[test]
fn keeps_to_the_depth_of_each_pattern() {
    let project = Project::new(&["x.md", "a/x.md", "a/b/c/x.md", "a/b/c/d/x.md"]);
    assert_eq!(project.paths(&[raw("**/x.md", 0)]), ["x.md"]);
    assert_eq!(
        project.paths(&[raw("**/x.md", 3)]),
        ["a/b/c/x.md", "a/x.md", "x.md"]
    );
}

#[test]
fn skips_build_folders_but_not_a_skill_with_that_name() {
    let project = Project::new(&[
        "CLAUDE.md",
        "build/CLAUDE.md",
        "node_modules/lib/CLAUDE.md",
        "packages/TMP1/CLAUDE.md",
        ".hidden/CLAUDE.md",
        "packages/web/CLAUDE.md",
        ".claude/skills/build/SKILL.md",
        ".claude/skills/build/scripts/run.sh",
        ".claude/skills/pdf/SKILL.md",
        ".claude/skills/pdf/node_modules/lib/index.js",
    ]);
    let patterns = [raw("**/CLAUDE.md", 3), raw(".claude/skills/**", 8)];
    assert_eq!(
        project.paths(&patterns),
        [
            ".claude/skills/build/SKILL.md",
            ".claude/skills/build/scripts/run.sh",
            ".claude/skills/pdf/SKILL.md",
            "CLAUDE.md",
            "packages/web/CLAUDE.md",
        ]
    );
}

/// One pattern opens a folder that another one skips. Only the first may use it.
#[test]
fn a_folder_opened_for_one_pattern_stays_skipped_for_the_others() {
    let project = Project::new(&["docs/build/CLAUDE.md", "docs/build/spec.txt"]);
    let patterns = [raw("**/CLAUDE.md", 3), raw("docs/**/*.txt", 8)];
    assert_eq!(project.paths(&patterns), ["docs/build/spec.txt"]);
}

#[test]
fn never_enters_git_folders() {
    let project = Project::new(&[
        ".git/CLAUDE.md",
        "sub/.git/CLAUDE.md",
        ".claude/skills/x/.git/config",
        ".claude/skills/.git/config",
        ".claude/skills/module/.git", // a submodule has a file
    ]);
    let patterns = [
        raw("**/CLAUDE.md", 3),
        raw("**", 8),
        raw(".claude/skills/**", 8),
    ];
    assert_eq!(project.paths(&patterns), Vec::<String>::new());
}

#[test]
fn never_follows_links() {
    let project = Project::new(&["real.txt"]);
    let outside = project.base.join("outside");
    fs::create_dir(&outside).unwrap();
    fs::write(outside.join("SKILL.md"), "secret").unwrap();
    fs::create_dir_all(project.path.join(".claude")).unwrap();
    let link = project.path.join(".claude").join("skills");

    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&outside, &link).unwrap();
        let file = project.path.join("CLAUDE.md");
        std::os::unix::fs::symlink(outside.join("SKILL.md"), file).unwrap();
    }
    #[cfg(windows)]
    assert!(std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(&link)
        .arg(&outside)
        .stdout(std::process::Stdio::null())
        .status()
        .unwrap()
        .success());

    assert!(link.join("SKILL.md").exists());
    let patterns = [raw(".claude/skills/**", 8), raw("CLAUDE.md", 0)];
    assert_eq!(project.paths(&patterns), Vec::<String>::new());
}

#[test]
fn refuses_patterns_that_could_leave_the_project() {
    for bad in [
        "",
        "/a",
        "a/",
        "a//b",
        "../a",
        "a/../b",
        "./a",
        "a\\b",
        "C:/a",
        "a:b",
        "a\0b",
        "a**",
        "**b",
        ".git/config",
        "a/.GIT/**",
        "GIT~1/x",
        "a/b/c/d/e/f/g/h/i",
    ] {
        let result = Patterns::new(&[raw(bad, 3)]);
        assert_eq!(
            result.err().unwrap().code,
            ErrorCode::InvalidInput,
            "{bad:?}"
        );
    }
    assert!(Patterns::new(&[raw("a", MAX_DEPTH + 1)]).is_err());
    assert!(Patterns::new(&[raw(&"x".repeat(MAX_PART_CHARS + 1), 0)]).is_err());
    assert!(Patterns::new(&[]).is_err());
    assert!(Patterns::new(&vec![raw("a", 0); MAX_PATTERNS + 1]).is_err());
}

#[test]
fn stops_at_the_limit_and_keeps_the_files_near_the_top() {
    let project = Project::new(&["CLAUDE.md"]);
    let deep = project.path.join("docs").join("specs").join("many");
    fs::create_dir_all(&deep).unwrap();
    for index in 0..MAX_FILES {
        fs::write(deep.join(format!("{index}.md")), "").unwrap();
    }
    let found = project.find(&[raw("docs/specs/**", 8), raw("CLAUDE.md", 0)]);
    assert!(found.incomplete);
    assert_eq!(found.files.len(), MAX_FILES);
    assert_eq!(found.files[0].path, "CLAUDE.md");
}

#[test]
fn a_missing_project_is_an_error() {
    let project = Project::new(&[]);
    let patterns = Patterns::new(&[raw("a", 0)]).unwrap();
    let skip = SkipDirs::new(&[]).unwrap();
    let result = find(&project.path.join("gone"), &patterns, &skip);
    assert_eq!(result.unwrap_err().code, ErrorCode::NotFound);
}
