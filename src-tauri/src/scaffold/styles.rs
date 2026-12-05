//! The CSS frameworks, and the edits that add one to a new project if its tool doesn't
//! (SPEC-phase-4.md §4).

use super::edits::{edit, Edit};

pub const NONE: &str = "none";
pub const TAILWIND: &str = "tailwind";
pub const BOOTSTRAP: &str = "bootstrap";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Style {
    pub id: &'static str,
    pub label: &'static str,
    pub description: &'static str,
    /// The base name of a pair of files in `public/stack-icons/`.
    pub icon: &'static str,
}

pub const STYLES: &[Style] = &[
    Style {
        id: NONE,
        label: "No CSS framework",
        description: "Only the template's own CSS",
        icon: "css3",
    },
    Style {
        id: TAILWIND,
        label: "Tailwind CSS",
        description: "Styles with small classes in the markup",
        icon: "tailwind",
    },
    Style {
        id: BOOTSTRAP,
        label: "Bootstrap",
        description: "Ready-made styles. Only its CSS, not its JavaScript",
        icon: "bootstrap",
    },
];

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

#[cfg(test)]
#[path = "styles_tests.rs"]
mod tests;
