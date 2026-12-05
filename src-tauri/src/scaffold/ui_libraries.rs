//! UI libraries for React (SPEC-phase-5.md §5.4). These are add-ons (ADR-0012 §5): no program
//! runs for them, not even shadcn's own tool. DevLab adds the packages and a provider with
//! exact edits. For shadcn/ui, it makes the changes of its manual installation and creates
//! its files, which never replace one. Every library follows the system's light or dark mode,
//! like the template.

use super::code_tools::Web;
use super::edits::{edit, Edit, NewFile};
use super::styles;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UiLibrary {
    MaterialUi,
    ChakraUi,
    Mantine,
    Shadcn,
}

pub const ALL: [UiLibrary; 4] = [
    UiLibrary::MaterialUi,
    UiLibrary::ChakraUi,
    UiLibrary::Mantine,
    UiLibrary::Shadcn,
];

impl UiLibrary {
    pub fn id(self) -> &'static str {
        match self {
            Self::MaterialUi => "material-ui",
            Self::ChakraUi => "chakra-ui",
            Self::Mantine => "mantine",
            Self::Shadcn => "shadcn",
        }
    }

    /// The base name of a pair of files in `public/stack-icons/`.
    pub fn icon(self) -> &'static str {
        match self {
            Self::MaterialUi => "materialui",
            Self::ChakraUi => "chakraui",
            Self::Mantine => "mantine",
            Self::Shadcn => "shadcn",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::MaterialUi => "Material UI",
            Self::ChakraUi => "Chakra UI",
            Self::Mantine => "Mantine",
            Self::Shadcn => "shadcn/ui",
        }
    }

    pub fn description(self) -> &'static str {
        match self {
            Self::MaterialUi => "Components in Google's Material Design",
            Self::ChakraUi => "Components that are styled with props",
            Self::Mantine => "Many components and hooks, with its own CSS",
            Self::Shadcn => "Components that are copied into the project",
        }
    }

    /// Shown after "Material UI needs React or Tauri with React.", as of M32.
    pub fn limits(self) -> &'static str {
        match self {
            Self::Shadcn => " Tauri has no choice of CSS framework yet, and the other projects weren't tested yet.",
            _ => " It wasn't tested with the other projects yet.",
        }
    }

    /// Whether this project can have it. Tauri's web part is a React app with Vite too (M32).
    pub fn works_with(self, web: Web) -> bool {
        match self {
            Self::Shadcn => web == Web::React,
            _ => matches!(web, Web::React | Web::Tauri),
        }
    }

    /// The only CSS framework that it can have. shadcn/ui is made with Tailwind CSS, and the
    /// others have their own styles.
    pub fn style(self) -> &'static str {
        match self {
            Self::Shadcn => styles::TAILWIND,
            _ => styles::NONE,
        }
    }

    /// After the edits for the CSS framework, and before those for the code tools.
    pub fn edits(self, web: Web) -> &'static [Edit] {
        match (self, web) {
            (Self::MaterialUi, Web::React) => MATERIAL_UI_REACT,
            (Self::ChakraUi, Web::React) => CHAKRA_UI_REACT,
            (Self::Mantine, Web::React) => MANTINE_REACT,
            (Self::Shadcn, Web::React) => SHADCN_REACT,
            (Self::MaterialUi, Web::Tauri) => MATERIAL_UI_TAURI,
            (Self::ChakraUi, Web::Tauri) => CHAKRA_UI_TAURI,
            (Self::Mantine, Web::Tauri) => MANTINE_TAURI,
            _ => &[],
        }
    }

    /// The files that DevLab creates. The template never has them.
    pub fn files(self, web: Web) -> &'static [NewFile] {
        match (self, web) {
            (Self::Shadcn, Web::React) => SHADCN_REACT_FILES,
            _ => &[],
        }
    }
}

const PACKAGE: &str = "package.json";
const MAIN: &str = "src/main.tsx";

/// Before the first line of `dependencies`, in alphabetical order.
macro_rules! packages {
    ($packages:literal) => {
        edit(
            PACKAGE,
            "    \"react\": \"",
            concat!($packages, "    \"react\": \""),
        )
    };
}

/// The project's own CSS comes after the library's, so it wins.
const MAIN_CSS: &str = "import './index.css'\n";
const MAIN_APP: &str = "import App from './App.tsx'\n\n";
const APP: &str = "    <App />\n";

const MATERIAL_UI_REACT: &[Edit] = &[
    packages!("    \"@emotion/react\": \"^11.14.0\",\n    \"@emotion/styled\": \"^11.14.1\",\n    \"@mui/material\": \"^9.6.0\",\n"),
    edit(
        MAIN,
        MAIN_CSS,
        "import { ThemeProvider, createTheme } from '@mui/material/styles'\nimport './index.css'\n",
    ),
    // With CSS variables, dark mode doesn't start with the light colors.
    edit(
        MAIN,
        MAIN_APP,
        "import App from './App.tsx'\n\n// Follows the system's light or dark mode.\nconst theme = createTheme({\n  cssVariables: true,\n  colorSchemes: { light: true, dark: true },\n})\n\n",
    ),
    edit(
        MAIN,
        APP,
        "    <ThemeProvider theme={theme}>\n      <App />\n    </ThemeProvider>\n",
    ),
];

/// Chakra's own reset stays: without it, its fields look different.
const CHAKRA_UI_REACT: &[Edit] = &[
    packages!("    \"@chakra-ui/react\": \"^3.38.0\",\n    \"@emotion/react\": \"^11.14.0\",\n"),
    edit(
        MAIN,
        MAIN_CSS,
        "import { ChakraProvider, createSystem, defaultConfig } from '@chakra-ui/react'\nimport './index.css'\n",
    ),
    edit(
        MAIN,
        MAIN_APP,
        "import App from './App.tsx'\n\n// Follows the system's light or dark mode.\nconst system = createSystem(defaultConfig, {\n  conditions: {\n    light: '@media (prefers-color-scheme: light)',\n    dark: '@media (prefers-color-scheme: dark)',\n  },\n})\n\n",
    ),
    edit(
        MAIN,
        APP,
        "    <ChakraProvider value={system}>\n      <App />\n    </ChakraProvider>\n",
    ),
];

/// Tauri's `main.tsx` has double quotes and semicolons, and no CSS of its own: `App.tsx`
/// imports `App.css`, so that comes after the library's CSS too.
const TAURI_APP: &str = "import App from \"./App\";\n\n";

const MATERIAL_UI_TAURI: &[Edit] = &[
    packages!("    \"@emotion/react\": \"^11.14.0\",\n    \"@emotion/styled\": \"^11.14.1\",\n    \"@mui/material\": \"^9.6.0\",\n"),
    edit(
        MAIN,
        TAURI_APP,
        "import { ThemeProvider, createTheme } from \"@mui/material/styles\";\nimport App from \"./App\";\n\n// Follows the system's light or dark mode.\nconst theme = createTheme({\n  cssVariables: true,\n  colorSchemes: { light: true, dark: true },\n});\n\n",
    ),
    edit(
        MAIN,
        APP,
        "    <ThemeProvider theme={theme}>\n      <App />\n    </ThemeProvider>\n",
    ),
];

const CHAKRA_UI_TAURI: &[Edit] = &[
    packages!("    \"@chakra-ui/react\": \"^3.38.0\",\n    \"@emotion/react\": \"^11.14.0\",\n"),
    edit(
        MAIN,
        TAURI_APP,
        "import { ChakraProvider, createSystem, defaultConfig } from \"@chakra-ui/react\";\nimport App from \"./App\";\n\n// Follows the system's light or dark mode.\nconst system = createSystem(defaultConfig, {\n  conditions: {\n    light: \"@media (prefers-color-scheme: light)\",\n    dark: \"@media (prefers-color-scheme: dark)\",\n  },\n});\n\n",
    ),
    edit(
        MAIN,
        APP,
        "    <ChakraProvider value={system}>\n      <App />\n    </ChakraProvider>\n",
    ),
];

const MANTINE_TAURI: &[Edit] = &[
    packages!("    \"@mantine/core\": \"^9.8.3\",\n    \"@mantine/hooks\": \"^9.8.3\",\n"),
    edit(
        MAIN,
        TAURI_APP,
        "import { MantineProvider } from \"@mantine/core\";\nimport \"@mantine/core/styles.css\";\nimport App from \"./App\";\n\n",
    ),
    edit(
        MAIN,
        APP,
        "    <MantineProvider defaultColorScheme=\"auto\">\n      <App />\n    </MantineProvider>\n",
    ),
];

const MANTINE_REACT: &[Edit] = &[
    packages!("    \"@mantine/core\": \"^9.8.3\",\n    \"@mantine/hooks\": \"^9.8.3\",\n"),
    edit(
        MAIN,
        MAIN_CSS,
        "import { MantineProvider } from '@mantine/core'\nimport '@mantine/core/styles.css'\nimport './index.css'\n",
    ),
    // "auto" follows the system's light or dark mode.
    edit(
        MAIN,
        APP,
        "    <MantineProvider defaultColorScheme=\"auto\">\n      <App />\n    </MantineProvider>\n",
    ),
];

/// From shadcn's manual installation, for its "base-nova" style. That style also needs Base
/// UI: `shadcn add` doesn't install it, and its components don't build without it. TypeScript
/// 7 no longer accepts `baseUrl`, so only `paths` is set. The template's `--accent` is
/// renamed, because shadcn/ui has a variable with the same name. `--border` stays: both are a
/// light gray.
const SHADCN_REACT: &[Edit] = &[
    packages!("    \"@base-ui/react\": \"^1.9.0\",\n    \"class-variance-authority\": \"^0.7.1\",\n    \"cn\": \"^0.5.2\",\n    \"lucide-react\": \"^1.82.0\",\n"),
    // After the last line of `dependencies`, which ends with `"`.
    edit(
        PACKAGE,
        "\"\n  },\n  \"devDependencies\": {\n",
        "\",\n    \"shadcn\": \"^4.23.1\",\n    \"tw-animate-css\": \"^1.4.0\"\n  },\n  \"devDependencies\": {\n",
    ),
    edit(
        "tsconfig.json",
        "{\n  \"files\": [],\n",
        "{\n  \"compilerOptions\": {\n    \"paths\": { \"@/*\": [\"./src/*\"] }\n  },\n  \"files\": [],\n",
    ),
    edit(
        "tsconfig.app.json",
        "  \"compilerOptions\": {\n",
        "  \"compilerOptions\": {\n    \"paths\": { \"@/*\": [\"./src/*\"] },\n",
    ),
    edit(
        "vite.config.ts",
        "import react from '@vitejs/plugin-react'\n",
        "import { fileURLToPath } from 'node:url'\nimport react from '@vitejs/plugin-react'\n",
    ),
    edit(
        "vite.config.ts",
        "  plugins: [react(), tailwindcss()],\n",
        "  plugins: [react(), tailwindcss()],\n  resolve: {\n    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },\n  },\n",
    ),
    edit(
        "src/index.css",
        "@import \"tailwindcss\";\n\n",
        include_str!("files/ui-libraries/shadcn-css.txt"),
    ),
    edit(
        "src/index.css",
        "  --accent: #aa3bff;",
        "  --template-accent: #aa3bff;",
    ),
    edit(
        "src/index.css",
        "    --accent: #c084fc;",
        "    --template-accent: #c084fc;",
    ),
    edit(
        "src/App.css",
        "  color: var(--accent);",
        "  color: var(--template-accent);",
    ),
    edit(
        "src/App.css",
        "outline: 2px solid var(--accent);",
        "outline: 2px solid var(--template-accent);",
    ),
];

/// What shadcn's tool needs to add components, such as `shadcn add button`.
const SHADCN_REACT_FILES: &[NewFile] = &[
    NewFile {
        file: "components.json",
        text: include_str!("files/ui-libraries/shadcn-components.json"),
    },
    NewFile {
        file: "src/lib/utils.ts",
        text: "export { cn } from 'cn'\n",
    },
];

#[cfg(test)]
#[path = "ui_libraries_tests.rs"]
mod tests;
