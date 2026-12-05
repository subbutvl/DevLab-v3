//! Tools that check and format the code of a new web project, and Zod (SPEC-phase-5.md
//! §5.2). These are add-ons (ADR-0012 §5): no program runs for them. DevLab creates new
//! files, which never replace one, and adds the packages to `package.json` with exact
//! edits. Only Biome is set up by a project's own tool, `create-next-app`.

use super::edits::{edit, Edit, NewFile};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CodeTool {
    Eslint,
    Prettier,
    Biome,
    Zod,
}

pub const ALL: [CodeTool; 4] = [
    CodeTool::Eslint,
    CodeTool::Prettier,
    CodeTool::Biome,
    CodeTool::Zod,
];

/// The projects that can have them: the web projects, and since M32 Tauri and both Expo
/// templates. Each one has its own files and edits.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Web {
    React,
    Vue,
    Svelte,
    Angular,
    Next,
    Tauri,
    Expo,
    ExpoBlank,
}

impl CodeTool {
    pub fn id(self) -> &'static str {
        match self {
            Self::Eslint => "eslint",
            Self::Prettier => "prettier",
            Self::Biome => "biome",
            Self::Zod => "zod",
        }
    }

    /// The base name of a pair of files in `public/stack-icons/`.
    pub fn icon(self) -> &'static str {
        match self {
            Self::Eslint => "eslint",
            Self::Prettier => "prettier",
            Self::Biome => "biome",
            Self::Zod => "zod",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Eslint => "ESLint",
            Self::Prettier => "Prettier",
            Self::Biome => "Biome",
            Self::Zod => "Zod",
        }
    }

    pub fn description(self) -> &'static str {
        match self {
            Self::Eslint => "Finds problems in the code",
            Self::Prettier => "Formats the code",
            Self::Biome => "Finds problems and formats the code, instead of ESLint",
            Self::Zod => "Checks data, with types for TypeScript",
        }
    }

    /// Why some projects can't have it, as of M32. Shown after "ESLint needs …".
    pub fn limits(self) -> &'static str {
        match self {
            Self::Eslint => " Next.js already has it. React has Oxlint, and ESLint's tools for TypeScript don't support its version 7 yet.",
            Self::Prettier => " Angular already has it.",
            Self::Biome => " It doesn't fully support Vue and Svelte yet. React already has Oxlint, and Angular already has Prettier.",
            Self::Zod => "",
        }
    }

    /// Whether this project can have it.
    pub fn works_with(self, web: Web) -> bool {
        match self {
            // `typescript-eslint` 8.74 needs TypeScript below 6.1, and React has 7.0.
            Self::Eslint => matches!(web, Web::Vue | Web::Svelte | Web::Angular),
            Self::Prettier => web != Web::Angular,
            Self::Biome => web == Web::Next,
            Self::Zod => true,
        }
    }

    /// The files that DevLab creates. The template never has them.
    pub fn files(self, web: Web) -> &'static [NewFile] {
        match (self, web) {
            (Self::Eslint, Web::Vue) => ESLINT_VUE_FILES,
            (Self::Eslint, Web::Svelte) => ESLINT_SVELTE_FILES,
            (Self::Eslint, Web::Angular) => ESLINT_ANGULAR_FILES,
            (Self::Prettier, Web::React | Web::Vue) => PRETTIER_VITE_FILES,
            (Self::Prettier, Web::Svelte) => PRETTIER_SVELTE_FILES,
            (Self::Prettier, Web::Next) => PRETTIER_NEXT_FILES,
            (Self::Prettier, Web::Tauri) => PRETTIER_TAURI_FILES,
            (Self::Prettier, Web::Expo | Web::ExpoBlank) => PRETTIER_EXPO_FILES,
            _ => &[],
        }
    }

    /// After the edits for the CSS framework. `bootstrap` is whether that was Bootstrap.
    pub fn edits(self, web: Web, bootstrap: bool) -> &'static [Edit] {
        match (self, web) {
            (Self::Eslint, Web::Vue) => ESLINT_VUE,
            (Self::Eslint, Web::Svelte) => ESLINT_SVELTE,
            (Self::Eslint, Web::Angular) => ESLINT_ANGULAR,
            (Self::Prettier, Web::React | Web::Vue) => PRETTIER_VITE,
            (Self::Prettier, Web::Svelte) => PRETTIER_SVELTE,
            (Self::Prettier, Web::Next) => PRETTIER_NEXT,
            (Self::Prettier, Web::Tauri) => PRETTIER_VITE,
            (Self::Prettier, Web::Expo | Web::ExpoBlank) => PRETTIER_EXPO,
            (Self::Biome, Web::Next) => BIOME_NEXT,
            (Self::Zod, Web::React) => ZOD_REACT,
            (Self::Zod, Web::Vue) => ZOD_VUE,
            // Its template only has `dependencies` with Bootstrap.
            (Self::Zod, Web::Svelte) if bootstrap => ZOD_SVELTE_BOOTSTRAP,
            (Self::Zod, Web::Svelte) => ZOD_SVELTE,
            (Self::Zod, Web::Angular) => ZOD_ANGULAR,
            (Self::Zod, Web::Next) => ZOD_NEXT,
            (Self::Zod, Web::Tauri | Web::Expo | Web::ExpoBlank) => ZOD_LAST,
            _ => &[],
        }
    }
}

const PACKAGE: &str = "package.json";

/// Both come before lines that are in every one of these templates exactly once, and stay
/// there. So the edits don't depend on each other.
macro_rules! script {
    ($before:literal, $script:literal) => {
        edit(PACKAGE, $before, concat!($script, $before))
    };
}
macro_rules! dev {
    ($packages:literal) => {
        edit(
            PACKAGE,
            "    \"typescript\": ",
            concat!($packages, "    \"typescript\": "),
        )
    };
}

const ESLINT_VUE: &[Edit] = &[
    script!("    \"preview\": ", "    \"lint\": \"eslint .\",\n"),
    dev!("    \"@eslint/js\": \"^10.0.1\",\n    \"eslint\": \"^10.16.0\",\n    \"eslint-plugin-vue\": \"^10.13.0\",\n    \"globals\": \"^17.15.0\",\n    \"typescript-eslint\": \"^8.74.0\",\n"),
];
const ESLINT_SVELTE: &[Edit] = &[
    script!("    \"preview\": ", "    \"lint\": \"eslint .\",\n"),
    dev!("    \"@eslint/js\": \"^10.0.1\",\n    \"eslint\": \"^10.16.0\",\n    \"eslint-plugin-svelte\": \"^3.24.1\",\n    \"globals\": \"^17.15.0\",\n    \"typescript-eslint\": \"^8.74.0\",\n"),
];
const ESLINT_ANGULAR: &[Edit] = &[
    script!("    \"watch\": ", "    \"lint\": \"eslint .\",\n"),
    dev!("    \"@eslint/js\": \"^10.0.1\",\n    \"angular-eslint\": \"^22.8.0\",\n    \"eslint\": \"^10.16.0\",\n    \"typescript-eslint\": \"^8.74.0\",\n"),
];

const PRETTIER_VITE: &[Edit] = &[
    script!(
        "    \"preview\": ",
        "    \"format\": \"prettier --write .\",\n"
    ),
    dev!("    \"prettier\": \"^3.10.1\",\n"),
];
const PRETTIER_SVELTE: &[Edit] = &[
    script!(
        "    \"preview\": ",
        "    \"format\": \"prettier --write .\",\n"
    ),
    dev!("    \"prettier\": \"^3.10.1\",\n    \"prettier-plugin-svelte\": \"^4.2.0\",\n"),
];
/// Both Expo templates have the script `web`.
const PRETTIER_EXPO: &[Edit] = &[
    script!("    \"web\": ", "    \"format\": \"prettier --write .\",\n"),
    dev!("    \"prettier\": \"^3.10.1\",\n"),
];
const PRETTIER_NEXT: &[Edit] = &[
    script!(
        "    \"start\": ",
        "    \"format\": \"prettier --write .\",\n"
    ),
    dev!("    \"prettier\": \"^3.10.1\",\n"),
];

/// The text stays the same, so this makes sure that `create-next-app` set up Biome. It also
/// changes the line ends to `\n`. On Windows, the tool ends this file with `\r\n`, which
/// Biome reports as an error in a new project.
const BIOME_NEXT: &[Edit] = &[edit(
    PACKAGE,
    "    \"lint\": \"biome check\"",
    "    \"lint\": \"biome check\"",
)];

macro_rules! zod {
    ($before:literal) => {
        &[edit(
            PACKAGE,
            $before,
            concat!("    \"zod\": \"^4.6.7\",\n", $before),
        )]
    };
}
const ZOD_REACT: &[Edit] = zod!("    \"react-dom\": ");
const ZOD_VUE: &[Edit] = zod!("    \"vue\": ");
const ZOD_ANGULAR: &[Edit] = zod!("    \"tslib\": ");
const ZOD_NEXT: &[Edit] = zod!("    \"react-dom\": ");
const ZOD_SVELTE_BOOTSTRAP: &[Edit] = zod!("    \"bootstrap\": ");
/// After the last of `dependencies`, which ends with `"`. Their packages are in alphabetical
/// order, except Tauri's.
const ZOD_LAST: &[Edit] = &[edit(
    PACKAGE,
    "\"\n  },\n  \"devDependencies\": {\n",
    "\",\n    \"zod\": \"^4.6.7\"\n  },\n  \"devDependencies\": {\n",
)];
const ZOD_SVELTE: &[Edit] = &[edit(
    PACKAGE,
    "  \"devDependencies\": {\n",
    "  \"dependencies\": {\n    \"zod\": \"^4.6.7\"\n  },\n  \"devDependencies\": {\n",
)];

macro_rules! file {
    ($file:literal, $text:literal) => {
        NewFile {
            file: $file,
            text: include_str!(concat!("files/code-tools/", $text)),
        }
    };
}
const ESLINT_VUE_FILES: &[NewFile] = &[file!("eslint.config.js", "eslint-vue.txt")];
const ESLINT_SVELTE_FILES: &[NewFile] = &[file!("eslint.config.js", "eslint-svelte.txt")];
/// `.mjs`, because its `package.json` doesn't say that the files are modules.
const ESLINT_ANGULAR_FILES: &[NewFile] = &[file!("eslint.config.mjs", "eslint-angular.txt")];
/// The same style as the code of the Vite templates.
const PRETTIER_VITE_FILES: &[NewFile] = &[
    file!(".prettierignore", "prettierignore.txt"),
    file!(".prettierrc", "prettier-vite.txt"),
];
const PRETTIER_SVELTE_FILES: &[NewFile] = &[
    file!(".prettierignore", "prettierignore.txt"),
    file!(".prettierrc", "prettier-svelte.txt"),
];
/// Tauri's style is Prettier's own. Its build output is in `src-tauri`, which the
/// `.gitignore` there leaves out, but Prettier only reads the one at the top.
const PRETTIER_TAURI_FILES: &[NewFile] = &[
    file!(".prettierignore", "prettierignore-tauri.txt"),
    file!(".prettierrc", "prettier-tauri.txt"),
];
/// Expo's native folders are in its `.gitignore`, which Prettier reads.
const PRETTIER_EXPO_FILES: &[NewFile] = &[
    file!(".prettierignore", "prettierignore.txt"),
    file!(".prettierrc", "prettier-expo.txt"),
];
const PRETTIER_NEXT_FILES: &[NewFile] = &[
    file!(".prettierignore", "prettierignore.txt"),
    file!(".prettierrc", "prettier-next.txt"),
];

#[cfg(test)]
#[path = "code_tools_tests.rs"]
mod tests;
