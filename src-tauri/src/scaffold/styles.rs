//! Adds a CSS framework to a new project, if its tool doesn't (SPEC-phase-4.md §4). The
//! tools have exact versions, so their files are known. Each edit has to match exactly
//! once. If one doesn't, nothing is written, and the project isn't created.

use crate::error::{AppError, AppResult, ErrorCode};
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::Path;

const MAX_FILE: u64 = 256 * 1024;

pub const NONE: &str = "none";
pub const TAILWIND: &str = "tailwind";
pub const BOOTSTRAP: &str = "bootstrap";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Style {
    pub id: &'static str,
    pub label: &'static str,
    pub description: &'static str,
}

pub const STYLES: &[Style] = &[
    Style {
        id: NONE,
        label: "No CSS framework",
        description: "Only the template's own CSS",
    },
    Style {
        id: TAILWIND,
        label: "Tailwind CSS",
        description: "Styles with small classes in the markup",
    },
    Style {
        id: BOOTSTRAP,
        label: "Bootstrap",
        description: "Ready-made styles. Only its CSS, not its JavaScript",
    },
];

#[derive(Debug, PartialEq, Eq)]
pub struct Edit {
    pub file: &'static str,
    find: &'static str,
    replace: &'static str,
}

const fn edit(file: &'static str, find: &'static str, replace: &'static str) -> Edit {
    Edit {
        file,
        find,
        replace,
    }
}

const PACKAGE: &str = "package.json";
const VITE: &str = "vite.config.ts";

const TAILWIND_PLUGIN: Edit = edit(
    PACKAGE,
    "    \"@types/node\": ",
    "    \"@tailwindcss/vite\": \"^4.3.3\",\n    \"@types/node\": ",
);
const TAILWIND_PACKAGE: Edit = edit(
    PACKAGE,
    "    \"typescript\": ",
    "    \"tailwindcss\": \"^4.3.3\",\n    \"typescript\": ",
);
const TAILWIND_IMPORT: Edit = edit(
    VITE,
    "import { defineConfig } from 'vite'\n",
    "import tailwindcss from '@tailwindcss/vite'\nimport { defineConfig } from 'vite'\n",
);

/// The start of the CSS file in the Vite templates. Tailwind has to come first.
const CSS_START: &str = ":root {\n  --text: #6b6375;";
const CSS_TAILWIND: &str = "@import \"tailwindcss\";\n\n:root {\n  --text: #6b6375;";

pub const TAILWIND_REACT: &[Edit] = &[
    TAILWIND_PLUGIN,
    TAILWIND_PACKAGE,
    TAILWIND_IMPORT,
    edit(
        VITE,
        "plugins: [react()]",
        "plugins: [react(), tailwindcss()]",
    ),
    edit("src/index.css", CSS_START, CSS_TAILWIND),
];
pub const TAILWIND_VUE: &[Edit] = &[
    TAILWIND_PLUGIN,
    TAILWIND_PACKAGE,
    TAILWIND_IMPORT,
    edit(VITE, "plugins: [vue()]", "plugins: [vue(), tailwindcss()]"),
    edit("src/style.css", CSS_START, CSS_TAILWIND),
];
pub const TAILWIND_SVELTE: &[Edit] = &[
    TAILWIND_PLUGIN,
    TAILWIND_PACKAGE,
    TAILWIND_IMPORT,
    edit(
        VITE,
        "plugins: [svelte()]",
        "plugins: [svelte(), tailwindcss()]",
    ),
    edit("src/app.css", CSS_START, CSS_TAILWIND),
];

/// The project's own CSS comes after Bootstrap's, so it wins.
pub const BOOTSTRAP_REACT: &[Edit] = &[
    edit(
        PACKAGE,
        "    \"react\": \"",
        "    \"bootstrap\": \"^5.3.8\",\n    \"react\": \"",
    ),
    edit(
        "src/main.tsx",
        "import './index.css'\n",
        "import 'bootstrap/dist/css/bootstrap.min.css'\nimport './index.css'\n",
    ),
];
pub const BOOTSTRAP_VUE: &[Edit] = &[
    edit(
        PACKAGE,
        "    \"vue\": \"",
        "    \"bootstrap\": \"^5.3.8\",\n    \"vue\": \"",
    ),
    edit(
        "src/main.ts",
        "import './style.css'\n",
        "import 'bootstrap/dist/css/bootstrap.min.css'\nimport './style.css'\n",
    ),
];
pub const BOOTSTRAP_SVELTE: &[Edit] = &[
    edit(
        PACKAGE,
        "  \"devDependencies\": {\n",
        "  \"dependencies\": {\n    \"bootstrap\": \"^5.3.8\"\n  },\n  \"devDependencies\": {\n",
    ),
    edit(
        "src/main.ts",
        "import './app.css'\n",
        "import 'bootstrap/dist/css/bootstrap.min.css'\nimport './app.css'\n",
    ),
];
pub const BOOTSTRAP_NEXT: &[Edit] = &[
    edit(
        PACKAGE,
        "    \"next\": \"16",
        "    \"bootstrap\": \"^5.3.8\",\n    \"next\": \"16",
    ),
    edit(
        "app/layout.tsx",
        "import \"./globals.css\";\n",
        "import \"bootstrap/dist/css/bootstrap.min.css\";\nimport \"./globals.css\";\n",
    ),
];
pub const BOOTSTRAP_ANGULAR: &[Edit] = &[
    edit(
        PACKAGE,
        "    \"rxjs\": \"",
        "    \"bootstrap\": \"^5.3.8\",\n    \"rxjs\": \"",
    ),
    edit(
        "angular.json",
        "              \"src/styles.css\"\n",
        "              \"node_modules/bootstrap/dist/css/bootstrap.min.css\",\n              \"src/styles.css\"\n",
    ),
];

/// Changes files in `project`, which `create::check_result` checked: it has no links. All
/// edits are checked before the first file is written.
pub fn apply(project: &Path, edits: &[Edit]) -> AppResult<()> {
    let mut texts = BTreeMap::new();
    for edit in edits {
        let text = match texts.remove(edit.file) {
            Some(text) => text,
            None => read(&project.join(edit.file)).ok_or_else(|| unexpected(edit))?,
        };
        if text.matches(edit.find).count() != 1 {
            return Err(unexpected(edit));
        }
        texts.insert(edit.file, text.replacen(edit.find, edit.replace, 1));
    }
    for (file, text) in texts {
        fs::write(project.join(file), text)
            .map_err(|error| AppError::io("Couldn't add the CSS framework.", &error))?;
    }
    Ok(())
}

/// With `\n` line ends. None if it's missing, not a file, too large, or not text.
fn read(path: &Path) -> Option<String> {
    if !fs::symlink_metadata(path).ok()?.is_file() {
        return None;
    }
    let mut text = String::new();
    let mut file = File::open(path).ok()?.take(MAX_FILE + 1);
    let length = file.read_to_string(&mut text).ok()?;
    (length as u64 <= MAX_FILE).then(|| text.replace("\r\n", "\n"))
}

fn unexpected(edit: &Edit) -> AppError {
    AppError::new(
        ErrorCode::LaunchFailed,
        "A file isn't what DevLab expected, so it couldn't add the CSS framework.",
    )
    .with_detail(edit.file)
}

#[cfg(test)]
#[path = "styles_tests.rs"]
mod tests;
