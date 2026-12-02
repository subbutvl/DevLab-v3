use super::super::code_tools::CodeTool;
use super::super::edits::apply;
use super::super::package_managers::PackageManager;
use super::super::templates::find;
use super::*;
use serde_json::Value;
use std::fs;
use std::path::Path;

/// The files of the React template that the edits change, with the lines around the ones
/// that they need. Tailwind CSS adds itself to them first, if it's chosen.
const PACKAGE_JSON: &str = r#"{
  "name": "my-app",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "lint": "oxlint",
    "preview": "vite preview"
  },
  "dependencies": {
    "react": "^19.3.1",
    "react-dom": "^19.3.1"
  },
  "devDependencies": {
    "@types/node": "^24.19.2",
    "@vitejs/plugin-react": "^6.1.2",
    "typescript": "~7.0.2",
    "vite": "^8.3.6"
  }
}
"#;
const MAIN_TSX: &str = "import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
";
const TSCONFIG: &str = r#"{
  "files": [],
  "references": [
    { "path": "./tsconfig.app.json" },
    { "path": "./tsconfig.node.json" }
  ]
}
"#;
const TSCONFIG_APP: &str = r#"{
  "compilerOptions": {
    "target": "es2023",
    "noEmit": true
  },
  "include": ["src"]
}
"#;
const VITE_CONFIG: &str = "import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
})
";
const INDEX_CSS: &str = ":root {
  --text: #6b6375;
  --accent: #aa3bff;
  --accent-bg: rgba(170, 59, 255, 0.1);
}

@media (prefers-color-scheme: dark) {
  :root {
    --accent: #c084fc;
  }
}
";
const APP_CSS: &str = ".counter {
  color: var(--accent);
  &:focus-visible {
    outline: 2px solid var(--accent);
  }
}
";

fn react_project() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    let write = |file: &str, text: &str| {
        let path = dir.path().join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    };
    write("package.json", PACKAGE_JSON);
    write("src/main.tsx", MAIN_TSX);
    write("tsconfig.json", TSCONFIG);
    write("tsconfig.app.json", TSCONFIG_APP);
    write("vite.config.ts", VITE_CONFIG);
    write("src/index.css", INDEX_CSS);
    write("src/App.css", APP_CSS);
    dir
}

/// Creates a React project with these choices, as DevLab does after the tool.
fn create(
    ui: UiLibrary,
    tools: Vec<CodeTool>,
    manager: Option<PackageManager>,
) -> tempfile::TempDir {
    let choice = find("react", Some(ui.style())).unwrap();
    let choice = choice.with_ui(Some(ui)).unwrap().with_tools(tools).unwrap();
    let choice = choice.with_manager(manager).unwrap();
    let dir = react_project();
    apply(dir.path(), choice.edits(), &choice.new_files(), "my-app").unwrap();
    dir
}

fn read(dir: &Path, file: &str) -> String {
    fs::read_to_string(dir.join(file)).unwrap()
}

fn json(dir: &Path, file: &str) -> Value {
    serde_json::from_str(&read(dir, file)).unwrap()
}

#[test]
fn the_packages_are_added_in_order() {
    let wanted: &[(UiLibrary, &[&str])] = &[
        (
            UiLibrary::MaterialUi,
            &["@emotion/react", "@emotion/styled", "@mui/material"],
        ),
        (UiLibrary::ChakraUi, &["@chakra-ui/react", "@emotion/react"]),
        (UiLibrary::Mantine, &["@mantine/core", "@mantine/hooks"]),
        (
            UiLibrary::Shadcn,
            &[
                "@base-ui/react",
                "class-variance-authority",
                "cn",
                "lucide-react",
                "shadcn",
                "tw-animate-css",
            ],
        ),
    ];
    for (ui, packages) in wanted {
        let dir = create(*ui, Vec::new(), None);
        let package = json(dir.path(), "package.json");
        let names: Vec<_> = package["dependencies"]
            .as_object()
            .unwrap()
            .keys()
            .cloned()
            .collect();
        let mut sorted = names.clone();
        sorted.sort();
        assert_eq!(names, sorted, "{ui:?}");
        let mut expected: Vec<_> = packages.iter().map(|name| (*name).to_string()).collect();
        expected.extend(["react".to_string(), "react-dom".to_string()]);
        expected.sort();
        assert_eq!(names, expected, "{ui:?}");
        assert!(
            package["devDependencies"]["tailwindcss"].is_string() == (*ui == UiLibrary::Shadcn)
        );
    }
}

#[test]
fn works_with_the_code_tools_and_the_package_managers() {
    for ui in ALL {
        for manager in [None, Some(PackageManager::Pnpm), Some(PackageManager::Yarn)] {
            let tools = vec![CodeTool::Prettier, CodeTool::Zod];
            let dir = create(ui, tools, manager);
            let package = json(dir.path(), "package.json");
            assert!(package["dependencies"]["zod"].is_string(), "{ui:?}");
            assert!(package["devDependencies"]["prettier"].is_string(), "{ui:?}");
            assert_eq!(package["packageManager"].is_string(), manager.is_some());
            assert!(dir.path().join(".prettierrc").is_file());
        }
    }
}

#[test]
fn the_app_is_inside_the_provider() {
    for (ui, open, close) in [
        (
            UiLibrary::MaterialUi,
            "<ThemeProvider theme={theme}>",
            "</ThemeProvider>",
        ),
        (
            UiLibrary::ChakraUi,
            "<ChakraProvider value={system}>",
            "</ChakraProvider>",
        ),
        (
            UiLibrary::Mantine,
            "<MantineProvider defaultColorScheme=\"auto\">",
            "</MantineProvider>",
        ),
    ] {
        let main = read(create(ui, Vec::new(), None).path(), "src/main.tsx");
        let wrapped = format!("    {open}\n      <App />\n    {close}\n  </StrictMode>");
        assert!(main.contains(&wrapped), "{main}");
        // The template's CSS comes last, so it wins.
        let own = main.find("import './index.css'").unwrap();
        let imports = main.match_indices("import ").map(|(at, _)| at);
        assert!(imports.filter(|at| *at > own).count() == 1, "{main}");
    }
    let main = read(
        create(UiLibrary::Mantine, Vec::new(), None).path(),
        "src/main.tsx",
    );
    assert!(main.contains("import '@mantine/core/styles.css'\nimport './index.css'\n"));
    // shadcn/ui needs no provider.
    let main = read(
        create(UiLibrary::Shadcn, Vec::new(), None).path(),
        "src/main.tsx",
    );
    assert_eq!(main, MAIN_TSX);
}

#[test]
fn the_themes_follow_the_system() {
    let main = read(
        create(UiLibrary::MaterialUi, Vec::new(), None).path(),
        "src/main.tsx",
    );
    // Without CSS variables, dark mode starts with the light colors.
    assert!(main.contains("  cssVariables: true,\n  colorSchemes: { light: true, dark: true },\n"));
    let main = read(
        create(UiLibrary::ChakraUi, Vec::new(), None).path(),
        "src/main.tsx",
    );
    assert!(main.contains("dark: '@media (prefers-color-scheme: dark)',"));
    let css = read(
        create(UiLibrary::Shadcn, Vec::new(), None).path(),
        "src/index.css",
    );
    assert!(!css.contains(".dark"), "{css}");
    assert!(!css.contains("@custom-variant"), "{css}");
    let dark = css
        .split("@media (prefers-color-scheme: dark) {")
        .nth(1)
        .unwrap();
    assert!(dark.starts_with("\n  :root {\n    --background: oklch(0.145 0 0);"));
}

#[test]
fn shadcn_is_set_up_like_its_manual_installation() {
    let dir = create(UiLibrary::Shadcn, Vec::new(), None);
    let dir = dir.path();
    let css = read(dir, "src/index.css");
    let start =
        "@import \"tailwindcss\";\n@import \"tw-animate-css\";\n@import \"shadcn/tailwind.css\";\n";
    assert!(css.starts_with(start), "{css}");
    // shadcn/ui's colors come first, and then the template's own CSS.
    let template = css.find(":root {\n  --text: #6b6375;").unwrap();
    assert!(css.find("@layer base").unwrap() < template);

    // TypeScript 7 doesn't accept `baseUrl` any more.
    for file in ["tsconfig.json", "tsconfig.app.json"] {
        let config = json(dir, file);
        let options = &config["compilerOptions"];
        assert_eq!(options["paths"]["@/*"][0], "./src/*", "{file}");
        assert!(options.get("baseUrl").is_none(), "{file}");
    }
    let app = json(dir, "tsconfig.app.json");
    assert_eq!(app["compilerOptions"]["target"], "es2023");
    let vite = read(dir, "vite.config.ts");
    assert!(vite.contains("alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) }"));

    let components = json(dir, "components.json");
    assert_eq!(components["tailwind"]["css"], "src/index.css");
    assert_eq!(components["style"], "base-nova");
    assert_eq!(components["rsc"], false);
    assert_eq!(components["aliases"]["utils"], "@/lib/utils");
    assert_eq!(read(dir, "src/lib/utils.ts"), "export { cn } from 'cn'\n");
}

/// Otherwise, shadcn/ui's `--accent` would have the template's purple.
#[test]
fn the_template_keeps_its_own_accent() {
    let dir = create(UiLibrary::Shadcn, Vec::new(), None);
    let css = read(dir.path(), "src/index.css");
    let app = read(dir.path(), "src/App.css");
    assert!(css.contains("  --template-accent: #aa3bff;"));
    assert!(css.contains("    --template-accent: #c084fc;"));
    assert!(!css.contains("--accent: #"), "{css}");
    assert!(!app.contains("var(--accent)"), "{app}");
    assert_eq!(app.matches("var(--template-accent)").count(), 2);
    assert!(css.contains("--accent-bg: rgba(170, 59, 255, 0.1);"));
}

#[test]
fn only_react_and_tauri_with_their_own_css_framework() {
    for ui in ALL {
        let react = find("react", Some(ui.style())).unwrap();
        assert!(react.with_ui(Some(ui)).is_ok(), "{ui:?}");
        for style in [styles::NONE, styles::TAILWIND, styles::BOOTSTRAP] {
            let fits = find("react", Some(style))
                .unwrap()
                .with_ui(Some(ui))
                .is_ok();
            assert_eq!(fits, style == ui.style(), "{ui:?} {style}");
        }
        for (other, style) in [
            ("vue", ui.style()),
            ("nextjs", ui.style()),
            ("expo", ""),
            ("electron-react", ""),
        ] {
            let style = (!style.is_empty()).then_some(style);
            let choice = find(other, style).unwrap();
            assert!(choice.with_ui(Some(ui)).is_err(), "{ui:?} {other}");
        }
        // Tauri has no choice of CSS framework, so not shadcn/ui.
        let tauri = find("tauri-react", None).unwrap().with_ui(Some(ui));
        assert_eq!(tauri.is_ok(), ui != UiLibrary::Shadcn, "{ui:?}");
    }
    assert!(find("vue", Some(styles::NONE))
        .unwrap()
        .with_ui(None)
        .is_ok());
}

#[test]
fn the_ids_and_labels_are_unique() {
    let mut ids: Vec<_> = ALL.iter().map(|ui| ui.id()).collect();
    let mut labels: Vec<_> = ALL.iter().map(|ui| ui.label()).collect();
    ids.sort_unstable();
    ids.dedup();
    labels.sort_unstable();
    labels.dedup();
    assert_eq!((ids.len(), labels.len()), (ALL.len(), ALL.len()));
}

/// The documented order: the CSS framework, the UI library, the code tools, and then the
/// package manager. Today's edits don't depend on it, but later ones can.
#[test]
fn the_edits_come_in_order() {
    let choice = find("react", Some(styles::TAILWIND)).unwrap();
    let choice = choice.with_ui(Some(UiLibrary::Shadcn)).unwrap();
    let choice = choice.with_tools(vec![CodeTool::Prettier]).unwrap();
    let choice = choice.with_manager(Some(PackageManager::Pnpm)).unwrap();
    let edits = choice.edits();
    let at = |edit: &Edit| edits.iter().position(|e| *e == edit).unwrap();
    let css = at(styles::TAILWIND_REACT.last().unwrap());
    let ui = at(&SHADCN_REACT[0]);
    let tools = at(&CodeTool::Prettier.edits(Web::React, false)[0]);
    let manager =
        at(&PackageManager::Pnpm.edits(super::super::package_managers::Project::Plain)[0]);
    assert!(
        css < ui && ui < tools && tools < manager,
        "{css} {ui} {tools} {manager}"
    );
}

/// Tauri's `main.tsx` from `create-tauri-app`, which ends its lines with `\r\n` on Windows.
const TAURI_MAIN: &str = r#"import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
"#;

#[test]
fn tauri_gets_the_same_providers() {
    for (ui, open, import, package) in [
        (
            UiLibrary::MaterialUi,
            "<ThemeProvider theme={theme}>",
            "@mui/material/styles",
            "@mui/material",
        ),
        (
            UiLibrary::ChakraUi,
            "<ChakraProvider value={system}>",
            "@chakra-ui/react",
            "@chakra-ui/react",
        ),
        (
            UiLibrary::Mantine,
            "<MantineProvider defaultColorScheme=\"auto\">",
            "@mantine/core",
            "@mantine/core",
        ),
    ] {
        let dir = tempfile::tempdir().unwrap();
        let main = dir.path().join("src/main.tsx");
        fs::create_dir_all(main.parent().unwrap()).unwrap();
        fs::write(&main, TAURI_MAIN.replace('\n', "\r\n")).unwrap();
        fs::write(dir.path().join("package.json"), PACKAGE_JSON).unwrap();
        let choice = find("tauri-react", None)
            .unwrap()
            .with_ui(Some(ui))
            .unwrap();
        apply(dir.path(), choice.edits(), &choice.new_files(), "my-app").unwrap();
        let text = read(dir.path(), "src/main.tsx");
        assert!(
            text.contains(&format!("    {open}\n      <App />\n")),
            "{text}"
        );
        // In the template's style. Mantine's CSS comes before the app, which imports App.css.
        if ui == UiLibrary::Mantine {
            let css = text.find("import \"@mantine/core/styles.css\";").unwrap();
            assert!(
                css < text.find("import App from \"./App\";").unwrap(),
                "{text}"
            );
        }
        let library = text.find(&format!("from \"{import}\";")).unwrap();
        assert!(
            library < text.find("import App from \"./App\";").unwrap(),
            "{text}"
        );
        assert!(
            !text.contains("from '") && !text.contains("import '"),
            "{text}"
        );
        assert!(json(dir.path(), "package.json")["dependencies"][package].is_string());
    }
}
