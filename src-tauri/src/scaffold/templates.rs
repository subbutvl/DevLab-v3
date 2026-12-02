//! The templates that a project starts from (SPEC-phase-4.md §3 and §4). The webview can't
//! choose a program or an argument: it only sends ids, which `catalog` checks.

use super::basics::{self, Basic};
use super::code_tools::{CodeTool, Web};
use super::edits::{Edit, NewFile};
use super::electron;
use super::expo;
use super::npm::{
    Package, ANGULAR_CLI, CREATE_ELECTRON, CREATE_NEXT_APP, CREATE_TAURI_APP, CREATE_VITE,
    EXPO_BLANK, EXPO_DEFAULT,
};
use super::package_managers::{PackageManager, Project};
use super::styles::{self, Style, STYLES};
use super::ui_libraries::UiLibrary;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Copy)]
pub struct Template {
    pub id: &'static str,
    /// What kind of project it is, as a heading.
    pub group: &'static str,
    /// The base name of a pair of files in `public/stack-icons/`.
    pub icon: &'static str,
    pub label: &'static str,
    pub description: &'static str,
    /// The CSS frameworks to choose from, with "none" first. Empty if there's no choice.
    pub styles: &'static [Style],
    /// The basic files that its tool doesn't create, so DevLab can add them.
    pub basics: &'static [Basic],
    kind: Kind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    /// The name of the template for `dotnet new`. They are part of the SDK.
    Dotnet(&'static str),
    /// The name of the template for `create-vite`.
    Vite(&'static str),
    Next,
    Angular,
    Tauri,
    /// electron-vite's starter, with React.
    Electron,
    ExpoDefault,
    ExpoBlank,
}

/// The `dotnet` templates have none of them.
const ALL_BASICS: &[Basic] = &[
    Basic::Readme,
    Basic::Gitignore,
    Basic::Editorconfig,
    Basic::License,
];
/// The npm tools create a README and a `.gitignore`.
const NPM_BASICS: &[Basic] = &[Basic::Editorconfig, Basic::License];
/// Expo's templates have a `.gitignore` and Expo's own license, which `create-expo` also
/// keeps. The blank one has no README.
const EXPO_BASICS: &[Basic] = &[Basic::Editorconfig];
const EXPO_BLANK_BASICS: &[Basic] = &[Basic::Readme, Basic::Editorconfig];
/// The Angular CLI also creates an `.editorconfig`.
const ANGULAR_BASICS: &[Basic] = &[Basic::License];
/// electron-vite's starter also creates an `.editorconfig`, and writes a README.
const ELECTRON_BASICS: &[Basic] = &[Basic::License];
/// The MAUI template has a `.gitignore`.
const MAUI_BASICS: &[Basic] = &[Basic::Readme, Basic::Editorconfig, Basic::License];

const fn dotnet(
    id: &'static str,
    label: &'static str,
    description: &'static str,
    short_name: &'static str,
) -> Template {
    Template {
        id,
        group: ".NET",
        icon: "dotnet",
        label,
        description,
        styles: &[],
        basics: ALL_BASICS,
        kind: Kind::Dotnet(short_name),
    }
}

const fn web(
    id: &'static str,
    label: &'static str,
    description: &'static str,
    kind: Kind,
) -> Template {
    Template {
        id,
        group: "Web",
        icon: id,
        label,
        description,
        styles: STYLES,
        basics: if matches!(kind, Kind::Angular) {
            ANGULAR_BASICS
        } else {
            NPM_BASICS
        },
        kind,
    }
}

const fn expo_app(
    id: &'static str,
    label: &'static str,
    description: &'static str,
    basics: &'static [Basic],
    kind: Kind,
) -> Template {
    Template {
        id,
        group: "Mobile",
        icon: "expo",
        label,
        description,
        styles: &[],
        basics,
        kind,
    }
}

pub const TEMPLATES: &[Template] = &[
    web(
        "react",
        "React",
        "A web app with TypeScript and Vite",
        Kind::Vite("react-ts"),
    ),
    web(
        "vue",
        "Vue",
        "A web app with TypeScript and Vite",
        Kind::Vite("vue-ts"),
    ),
    web(
        "svelte",
        "Svelte",
        "A web app with TypeScript and Vite",
        Kind::Vite("svelte-ts"),
    ),
    web(
        "angular",
        "Angular",
        "A web app with the Angular CLI",
        Kind::Angular,
    ),
    web(
        "nextjs",
        "Next.js",
        "A React app with pages from a server",
        Kind::Next,
    ),
    Template {
        id: "tauri-react",
        group: "Desktop",
        icon: "tauri",
        label: "Tauri with React",
        description: "A desktop app. Building it needs Rust",
        styles: &[],
        basics: NPM_BASICS,
        kind: Kind::Tauri,
    },
    Template {
        id: "electron-react",
        group: "Desktop",
        icon: "electron",
        label: "Electron with React",
        description: "A desktop app with Vite and TypeScript",
        styles: &[],
        basics: ELECTRON_BASICS,
        kind: Kind::Electron,
    },
    expo_app(
        "expo",
        "Expo",
        "An app for Android, iOS and the web, with sample screens",
        EXPO_BASICS,
        Kind::ExpoDefault,
    ),
    expo_app(
        "expo-blank",
        "Expo (blank)",
        "An empty app for Android and iOS, with TypeScript",
        EXPO_BLANK_BASICS,
        Kind::ExpoBlank,
    ),
    dotnet(
        "dotnet-webapi",
        ".NET Web API",
        "An HTTP API with ASP.NET Core",
        "webapi",
    ),
    dotnet(
        "dotnet-blazor",
        "Blazor",
        "A web app in C#, with a few sample pages",
        "blazor",
    ),
    Template {
        basics: MAUI_BASICS,
        ..dotnet(
            "dotnet-maui",
            ".NET MAUI app",
            "An app for Android, iOS, macOS and Windows, in C#",
            "maui",
        )
    },
    dotnet(
        "dotnet-console",
        ".NET console app",
        "A program for the command line",
        "console",
    ),
    dotnet(
        "dotnet-classlib",
        ".NET class library",
        "Code for other .NET projects to use",
        "classlib",
    ),
];

/// A template, a CSS framework that it has, if it has a choice, its UI library, its add-ons,
/// and its package manager. None is the usual one, such as npm.
#[derive(Debug, Clone)]
pub struct Choice {
    template: Template,
    style: &'static str,
    ui: Option<UiLibrary>,
    tools: Vec<CodeTool>,
    manager: Option<PackageManager>,
}

pub fn find(id: &str, style: Option<&str>) -> AppResult<Choice> {
    let template = TEMPLATES
        .iter()
        .find(|template| template.id == id)
        .copied()
        .ok_or_else(|| {
            AppError::invalid_input("DevLab doesn't know this template.").with_detail(id)
        })?;
    let refused = || AppError::invalid_input("This template doesn't have this choice.");
    let style = match style {
        None if template.styles.is_empty() => styles::NONE,
        None => return Err(refused()),
        Some(wanted) => {
            let found = template.styles.iter().find(|style| style.id == wanted);
            found.ok_or_else(refused)?.id
        }
    };
    Ok(Choice {
        template,
        style,
        ui: None,
        tools: Vec::new(),
        manager: None,
    })
}

impl Template {
    /// The web project that code tools can be added to, or None.
    pub fn web(&self) -> Option<Web> {
        match self.kind {
            Kind::Vite("react-ts") => Some(Web::React),
            Kind::Vite("vue-ts") => Some(Web::Vue),
            Kind::Vite("svelte-ts") => Some(Web::Svelte),
            Kind::Angular => Some(Web::Angular),
            Kind::Next => Some(Web::Next),
            Kind::Tauri => Some(Web::Tauri),
            Kind::ExpoDefault => Some(Web::Expo),
            Kind::ExpoBlank => Some(Web::ExpoBlank),
            _ => None,
        }
    }

    /// Which edits other package managers need, or None if it can only have the usual one.
    pub fn package_managers(&self) -> Option<Project> {
        match self.kind {
            Kind::Vite("react-ts") | Kind::Next | Kind::ExpoBlank => Some(Project::Plain),
            Kind::Tauri => Some(Project::Tauri),
            Kind::ExpoDefault => Some(Project::ExpoDefault),
            _ => None,
        }
    }
}

impl Choice {
    /// With this UI library, which needs its own CSS framework.
    pub fn with_ui(mut self, ui: Option<UiLibrary>) -> AppResult<Self> {
        let web = self.template.web();
        let fits =
            |ui: &UiLibrary| web.is_some_and(|web| ui.works_with(web)) && ui.style() == self.style;
        if !ui.iter().all(fits) {
            return Err(AppError::invalid_input(
                "This template doesn't have this choice.",
            ));
        }
        self.ui = ui;
        Ok(self)
    }

    /// With these add-ons. `catalog` checks which ones work together.
    pub fn with_tools(mut self, tools: Vec<CodeTool>) -> AppResult<Self> {
        let web = self.template.web();
        let fits = |tool: &CodeTool| web.is_some_and(|web| tool.works_with(web));
        if !tools.iter().all(fits) {
            return Err(AppError::invalid_input(
                "This template doesn't have this choice.",
            ));
        }
        self.tools = tools;
        Ok(self)
    }

    pub fn with_manager(mut self, manager: Option<PackageManager>) -> AppResult<Self> {
        if manager.is_some() && self.template.package_managers().is_none() {
            return Err(AppError::invalid_input(
                "This template doesn't have this choice.",
            ));
        }
        self.manager = manager;
        Ok(self)
    }

    /// None for `dotnet`.
    pub fn package(&self) -> Option<&'static Package> {
        match self.template.kind {
            Kind::Dotnet(_) => None,
            Kind::Vite(_) => Some(&CREATE_VITE),
            Kind::Next => Some(&CREATE_NEXT_APP),
            Kind::Angular => Some(&ANGULAR_CLI),
            Kind::Tauri => Some(&CREATE_TAURI_APP),
            Kind::Electron => Some(&CREATE_ELECTRON),
            Kind::ExpoDefault => Some(&EXPO_DEFAULT),
            Kind::ExpoBlank => Some(&EXPO_BLANK),
        }
    }

    /// Besides `create::check_name`, for all projects.
    pub fn check_name(&self, name: &str) -> AppResult<()> {
        match self.template.kind {
            Kind::ExpoDefault | Kind::ExpoBlank => expo::check_name(name),
            Kind::Electron => electron::check_name(name),
            _ => Ok(()),
        }
    }

    /// The arguments for the tool. `name` passed `create::check_name`. The output is
    /// relative to the private folder that the tool works in. No tool asks questions,
    /// installs or restores packages, or creates a git repository. Every option is given,
    /// so saved settings don't count.
    pub fn args(&self, name: &str) -> Vec<String> {
        let tailwind = self.style == styles::TAILWIND;
        let identifier = format!("com.example.{name}");
        let args: Vec<&str> = match self.template.kind {
            Kind::Dotnet(short_name) => vec![
                "new",
                short_name,
                "--name",
                name,
                "--output",
                name,
                "--no-restore",
                "--no-update-check",
            ],
            Kind::Vite(template) => vec![
                name,
                "--no-interactive",
                "--no-immediate",
                "--template",
                template,
            ],
            Kind::Next => vec![
                name,
                "--ts",
                "--app",
                "--no-src-dir",
                if self.tools.contains(&CodeTool::Biome) {
                    "--biome"
                } else {
                    "--eslint"
                },
                if tailwind {
                    "--tailwind"
                } else {
                    "--no-tailwind"
                },
                "--no-react-compiler",
                "--no-cache-components",
                "--no-agents-md",
                "--no-agent-feedback",
                "--import-alias",
                "@/*",
                "--use-npm",
                "--skip-install",
                "--disable-git",
                "--yes",
            ],
            Kind::Angular => vec![
                "new",
                name,
                "--defaults",
                "--interactive=false",
                "--skip-install",
                "--skip-git",
                "--package-manager=npm",
                "--ssr=false",
                "--ai-config=none",
                if tailwind {
                    "--style=tailwind"
                } else {
                    "--style=css"
                },
            ],
            Kind::Tauri => vec![
                name,
                "--manager",
                "npm",
                "--template",
                "react-ts",
                "--identifier",
                &identifier,
                "--yes",
            ],
            // Without `--skip`, it asks questions. With it, it would empty a folder that
            // exists, but the tool works in a new, empty one.
            Kind::Electron => vec![name, "--template", "react-ts", "--skip"],
            // Nothing runs. DevLab copies the template.
            Kind::ExpoDefault | Kind::ExpoBlank => Vec::new(),
        };
        args.into_iter().map(str::to_string).collect()
    }

    /// The basic files that DevLab can add.
    pub fn basics(&self) -> &'static [Basic] {
        self.template.basics
    }

    /// The text of the `.gitignore`, if DevLab can add one.
    pub fn gitignore(&self) -> &'static str {
        // The MAUI template has its own.
        let offered = self.template.basics.contains(&Basic::Gitignore);
        match self.template.kind {
            Kind::Dotnet(_) if offered => basics::DOTNET_GITIGNORE,
            _ => "",
        }
    }

    /// What DevLab changes after the tool, in this order: a CSS framework that the tool
    /// doesn't add, or the name in a template, then the UI library, the add-ons, and the
    /// package manager.
    pub fn edits(&self) -> Vec<&'static Edit> {
        let bootstrap = self.style == styles::BOOTSTRAP;
        let tools = self.template.web().into_iter().flat_map(|web| {
            let edits = self
                .tools
                .iter()
                .map(move |tool| tool.edits(web, bootstrap));
            edits.flatten()
        });
        let ui = self.template.web().zip(self.ui);
        let ui = ui.map_or(&[][..], |(web, ui)| ui.edits(web));
        let project = self.template.package_managers();
        let manager = self.manager.zip(project);
        let manager = manager.map_or(&[][..], |(manager, project)| manager.edits(project));
        let edits = self.template_edits().iter().chain(ui).chain(tools);
        edits.chain(manager).collect()
    }

    /// The files that DevLab creates for the UI library and the add-ons, by name. They never
    /// replace one.
    pub fn new_files(&self) -> Vec<&'static NewFile> {
        let web = self.template.web();
        let ui = web.zip(self.ui).map_or(&[][..], |(web, ui)| ui.files(web));
        let mut files: Vec<_> = web
            .into_iter()
            .flat_map(|web| self.tools.iter().flat_map(move |tool| tool.files(web)))
            .chain(ui)
            .map(|new| self.manager.map_or(new, |manager| manager.new_file(new)))
            .collect();
        files.sort_unstable_by_key(|new| new.file);
        files
    }

    fn template_edits(&self) -> &'static [Edit] {
        match (self.style, self.template.kind) {
            (styles::TAILWIND, Kind::Vite("react-ts")) => styles::TAILWIND_REACT,
            (styles::TAILWIND, Kind::Vite("vue-ts")) => styles::TAILWIND_VUE,
            (styles::TAILWIND, Kind::Vite("svelte-ts")) => styles::TAILWIND_SVELTE,
            (styles::BOOTSTRAP, Kind::Vite("react-ts")) => styles::BOOTSTRAP_REACT,
            (styles::BOOTSTRAP, Kind::Vite("vue-ts")) => styles::BOOTSTRAP_VUE,
            (styles::BOOTSTRAP, Kind::Vite("svelte-ts")) => styles::BOOTSTRAP_SVELTE,
            (styles::BOOTSTRAP, Kind::Next) => styles::BOOTSTRAP_NEXT,
            (styles::BOOTSTRAP, Kind::Angular) => styles::BOOTSTRAP_ANGULAR,
            (_, Kind::ExpoDefault) => expo::DEFAULT,
            (_, Kind::ExpoBlank) => expo::BLANK,
            _ => &[],
        }
    }

    /// Those files, for the confirmation.
    pub fn changed_files(&self) -> Vec<&'static str> {
        let mut files: Vec<_> = self.edits().iter().map(|edit| edit.file).collect();
        files.sort_unstable();
        files.dedup();
        files
    }
}

#[cfg(test)]
#[path = "templates_tests.rs"]
mod tests;
