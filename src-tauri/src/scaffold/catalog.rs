//! What can be chosen for a new project, and which choices work together (SPEC-phase-5.md
//! §2 and §4, ADR-0012). The webview only sends ids of choices. [`resolve`] checks them
//! again, with the same rules as `src/core/stack/`, and then against [`tested_sets`].

use super::basics::Basic;
use super::code_tools::{self, CodeTool};
use super::notes::{Note, NOTES};
use super::package_managers::{self, PackageManager};
use super::styles::{self, STYLES};
use super::templates::{self, Choice as Template, TEMPLATES};
use super::ui_libraries::{self, UiLibrary};
use crate::error::{AppError, AppResult};
use serde::Serialize;
use std::collections::BTreeMap;
use std::sync::LazyLock;

/// The template that a project starts from.
const BASE: &str = "base";
const CSS: &str = "css";
const UI: &str = "ui-library";
const TOOLS: &str = "code-tools";
const MANAGER: &str = "package-manager";

/// In the commands of a preview, instead of the project's name. It's no valid name.
const NAME: &str = "{name}";

/// The files of each tested set with an npm tool, as that tool and DevLab really created
/// them, without the basic files. Its key has the ids of the choices, in this order, with
/// "+". The ignored test `creates_every_npm_project` checks them.
static PROJECT_FILES: LazyLock<BTreeMap<String, Vec<String>>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("files/project-files.json")).unwrap_or_default()
});

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Category {
    pub id: &'static str,
    pub label: &'static str,
    pub multiple: bool,
    pub required: bool,
    /// How to show that nothing is chosen. It isn't a choice, so it has no id, and it never
    /// changes a request.
    pub none: Option<Nothing>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Nothing {
    pub label: &'static str,
    pub description: &'static str,
    /// The base name of a pair of files in `public/stack-icons/`.
    pub icon: Option<&'static str>,
}

/// At least one of them has to be chosen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Needs {
    pub any_of: Vec<&'static str>,
    pub reason: String,
}

/// Works in both directions.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Conflict {
    pub with: &'static str,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    pub id: &'static str,
    pub category: &'static str,
    /// A heading in its category, only to show it.
    pub group: &'static str,
    pub label: &'static str,
    pub description: &'static str,
    /// The base name of a pair of files in `public/stack-icons/`.
    pub icon: Option<&'static str>,
    /// The basic files that DevLab can add. Only a base has them.
    pub basics: &'static [Basic],
    pub needs: Vec<Needs>,
    pub conflicts: Vec<Conflict>,
}

/// Only ids. It's checked like any other selection.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preset {
    pub id: &'static str,
    pub label: &'static str,
    pub choices: Vec<&'static str>,
}

/// A set of choices that was created and built, and what it creates.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestedSet {
    /// In the order of the catalog.
    pub choices: Vec<&'static str>,
    /// In short, without the paths of this computer, and with `{name}` for the project's
    /// name. The confirmation shows exactly what runs.
    pub commands: Vec<Vec<String>>,
    /// Every file before the basic ones are added. None if they depend on the installed
    /// version of the tool.
    pub files: Option<Vec<String>>,
    /// The files that DevLab changes after the tool.
    pub changes: Vec<&'static str>,
    /// The files that DevLab creates for the choices. They're also in `files`.
    pub adds: Vec<&'static str>,
    /// A template package and its exact version, if DevLab copies its files and no tool
    /// runs.
    pub copies: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Catalog {
    pub categories: Vec<Category>,
    pub choices: Vec<Choice>,
    pub presets: Vec<Preset>,
    pub sets: Vec<TestedSet>,
    pub notes: Vec<Note>,
}

static CATALOG: LazyLock<Catalog> = LazyLock::new(build);

pub fn catalog() -> &'static Catalog {
    &CATALOG
}

fn build() -> Catalog {
    let categories = vec![
        Category {
            id: BASE,
            label: "Project",
            multiple: false,
            required: true,
            none: None,
        },
        Category {
            id: CSS,
            label: "CSS framework",
            multiple: false,
            required: false,
            none: Some(Nothing {
                label: "No CSS framework",
                description: "Only the template's own CSS",
                icon: Some("css3"),
            }),
        },
        Category {
            id: UI,
            label: "UI library",
            multiple: false,
            required: false,
            none: Some(Nothing {
                label: "No UI library",
                description: "Only the template's own components",
                icon: None,
            }),
        },
        Category {
            id: TOOLS,
            label: "Code tools",
            multiple: true,
            required: false,
            none: Some(Nothing {
                label: "No code tools",
                description: "Only the ones that the template has",
                icon: None,
            }),
        },
        Category {
            id: MANAGER,
            label: "Package manager",
            multiple: false,
            required: false,
            none: Some(Nothing {
                label: "npm",
                description: "The default for projects that use Node.js",
                icon: Some("npm"),
            }),
        },
    ];
    let bases = TEMPLATES.iter().map(|template| Choice {
        id: template.id,
        category: BASE,
        group: template.group,
        label: template.label,
        description: template.description,
        icon: Some(template.icon),
        basics: template.basics,
        needs: Vec::new(),
        conflicts: Vec::new(),
    });
    let frameworks = STYLES.iter().filter(|style| style.id != styles::NONE);
    let frameworks = frameworks.map(|style| Choice {
        id: style.id,
        category: CSS,
        group: "",
        label: style.label,
        description: style.description,
        icon: Some(style.icon),
        basics: &[],
        needs: vec![needs_base(style.label, "", |template| {
            template.styles.iter().any(|item| item.id == style.id)
        })],
        conflicts: Vec::new(),
    });
    let libraries = ui_libraries::ALL.into_iter().map(|ui| Choice {
        id: ui.id(),
        category: UI,
        group: "",
        label: ui.label(),
        description: ui.description(),
        icon: Some(ui.icon()),
        basics: &[],
        needs: std::iter::once(needs_base(ui.label(), ui.limits(), |template| {
            template.web().is_some_and(|web| ui.works_with(web))
        }))
        .chain(ui_style(ui).needs)
        .collect(),
        conflicts: ui_style(ui).conflicts,
    });
    let tools = code_tools::ALL.into_iter().map(|tool| Choice {
        id: tool.id(),
        category: TOOLS,
        group: "",
        label: tool.label(),
        description: tool.description(),
        icon: Some(tool.icon()),
        basics: &[],
        needs: vec![needs_base(tool.label(), tool.limits(), |template| {
            template.web().is_some_and(|web| tool.works_with(web))
        })],
        conflicts: if tool == CodeTool::Biome {
            vec![Conflict {
                with: CodeTool::Prettier.id(),
                reason: "Biome already formats the code, so it can't be combined with Prettier."
                    .to_string(),
            }]
        } else {
            Vec::new()
        },
    });
    let managers = package_managers::ALL.into_iter().map(|manager| Choice {
        id: manager.id(),
        category: MANAGER,
        group: "",
        label: manager.label(),
        description: manager.description(),
        icon: Some(manager.icon()),
        basics: &[],
        needs: vec![needs_base(manager.label(), "", |template| {
            template.package_managers().is_some()
        })],
        conflicts: Vec::new(),
    });
    let choices = bases.chain(frameworks).chain(libraries);
    let choices = choices.chain(tools).chain(managers);
    Catalog {
        categories,
        choices: choices.collect(),
        presets: presets(),
        sets: tested_sets(),
        notes: NOTES.to_vec(),
    }
}

/// The rules for the CSS framework that a UI library needs.
struct Rules {
    needs: Vec<Needs>,
    conflicts: Vec<Conflict>,
}

fn ui_style(ui: UiLibrary) -> Rules {
    let label = |id: &str| {
        STYLES
            .iter()
            .find(|style| style.id == id)
            .map(|style| style.label)
    };
    match ui.style() {
        styles::NONE => {
            let frameworks = STYLES.iter().filter(|style| style.id != styles::NONE);
            let conflicts = frameworks.map(|style| Conflict {
                with: style.id,
                reason: format!(
                    "{} has its own styles, so it can't be combined with {}.",
                    ui.label(),
                    style.label
                ),
            });
            Rules {
                needs: Vec::new(),
                conflicts: conflicts.collect(),
            }
        }
        id => Rules {
            needs: vec![Needs {
                any_of: vec![id],
                reason: format!("{} needs {}.", ui.label(), label(id).unwrap_or(id)),
            }],
            conflicts: Vec::new(),
        },
    }
}

/// For a choice that only works with some templates. `limits` comes after the reason.
fn needs_base(
    label: &str,
    limits: &str,
    works_with: impl Fn(&templates::Template) -> bool,
) -> Needs {
    let bases: Vec<_> = TEMPLATES
        .iter()
        .filter(|template| works_with(template))
        .collect();
    let labels: Vec<_> = bases.iter().map(|template| template.label).collect();
    let names = match labels.as_slice() {
        [most @ .., last] if !most.is_empty() => format!("{} or {last}", most.join(", ")),
        _ => labels.join(""),
    };
    Needs {
        any_of: bases.iter().map(|template| template.id).collect(),
        reason: format!("{label} needs {names}.{limits}"),
    }
}

fn presets() -> Vec<Preset> {
    let preset = |id, label, choices: &[&'static str]| Preset {
        id,
        label,
        choices: choices.to_vec(),
    };
    vec![
        preset("web-app", "Web app", &["react", styles::TAILWIND]),
        preset("website", "Website", &["nextjs", styles::TAILWIND]),
        preset("mobile-app", "Mobile app", &["expo"]),
        preset("desktop-app", "Desktop app", &["tauri-react"]),
        preset("dotnet-api", "API with .NET", &["dotnet-webapi"]),
        // M33: the newer choices.
        preset(
            "react-shadcn",
            "React with shadcn/ui",
            &["react", styles::TAILWIND, "shadcn", "prettier"],
        ),
        preset(
            "react-material",
            "React with Material UI",
            &["react", "material-ui"],
        ),
        preset("electron-app", "Electron app", &["electron-react"]),
        preset("maui-app", "App with .NET MAUI", &["dotnet-maui"]),
    ]
}

/// Every set that can be created (ADR-0012 §4). In M23 and M22, all of them were created
/// with DevLab's own code. Those with an npm tool were also built, but only the web part of
/// Tauri. Those with `dotnet` were built in M27, with SDK 11.0.100. The ones for Expo were
/// created and bundled in M28, and the ones with code tools were created and built in M29.
/// In M30, those with pnpm or Yarn were created and built, or bundled for Expo. In M31, those
/// with a UI library were created and built. In M32, Electron, MAUI, and Tauri and Expo with
/// code tools or UI libraries.
///
/// A set with an npm tool is only on the list if its files are in `PROJECT_FILES`. So a new
/// choice isn't offered just because the rules allow it.
fn tested_sets() -> Vec<TestedSet> {
    let mut sets = Vec::new();
    let managers = package_managers::ALL.into_iter().map(Some);
    let managers: Vec<_> = std::iter::once(None).chain(managers).collect();
    let uis = ui_libraries::ALL.into_iter().map(Some);
    let uis: Vec<_> = std::iter::once(None).chain(uis).collect();
    for template in TEMPLATES {
        for manager in &managers {
            // Since M32, also Tauri and Expo, which have no choice of CSS framework.
            let styles: Vec<_> = if template.styles.is_empty() {
                vec![None]
            } else {
                template.styles.iter().map(|style| Some(style.id)).collect()
            };
            for style in styles {
                for ui in &uis {
                    for tools in combinations() {
                        sets.extend(tested_set(template.id, style, *ui, tools, *manager));
                    }
                }
            }
        }
    }
    sets
}

/// Every combination of the code tools, also those that don't work. The first one is empty.
fn combinations() -> Vec<Vec<CodeTool>> {
    let mut all = vec![Vec::new()];
    for tool in code_tools::ALL {
        let with: Vec<Vec<_>> = all
            .iter()
            .map(|tools| tools.iter().copied().chain([tool]).collect())
            .collect();
        all.extend(with);
    }
    all
}

fn tested_set(
    base: &'static str,
    style: Option<&'static str>,
    ui: Option<UiLibrary>,
    tools: Vec<CodeTool>,
    manager: Option<PackageManager>,
) -> Option<TestedSet> {
    let mut choices = vec![base];
    choices.extend(style.filter(|style| *style != styles::NONE));
    choices.extend(ui.map(UiLibrary::id));
    choices.extend(tools.iter().map(|tool| tool.id()));
    choices.extend(manager.map(PackageManager::id));
    let template = templates::find(base, style).ok()?.with_ui(ui).ok()?;
    let template = template.with_tools(tools).ok()?;
    let template = template.with_manager(manager).ok()?;
    let files = PROJECT_FILES.get(&choices.join("+")).cloned();
    if template.package().is_some() && files.is_none() {
        return None;
    }
    Some(TestedSet {
        commands: short_commands(&template),
        files,
        changes: template.changed_files(),
        adds: template.new_files().iter().map(|new| new.file).collect(),
        copies: template
            .package()
            .filter(|package| !package.runs())
            .map(|package| format!("{}@{}", package.name, package.version)),
        choices,
    })
}

/// Only to show them. Nothing is ever started from these texts.
fn short_commands(template: &Template) -> Vec<Vec<String>> {
    let args = template.args(NAME);
    let command = |start: &[&str], rest: &[String]| -> Vec<String> {
        let start = start.iter().map(|part| (*part).to_string());
        start.chain(rest.iter().cloned()).collect()
    };
    match template.package() {
        None => vec![command(&["dotnet"], &args)],
        Some(package) => {
            let tool = format!("{}@{}", package.name, package.version);
            let install = command(&["npm", "ci", "--ignore-scripts"], &[]);
            if package.runs() {
                vec![install, command(&["node", &tool], &args)]
            } else {
                vec![install]
            }
        }
    }
}

fn refused(message: impl Into<String>, detail: &str) -> AppError {
    AppError::invalid_input(message).with_detail(detail)
}

/// The first rule that the choices don't meet. The same as `selectionProblems` in
/// `src/core/stack/selection.ts`, but one is enough.
fn check(catalog: &Catalog, selected: &[String]) -> AppResult<()> {
    let mut found = Vec::new();
    for (index, id) in selected.iter().enumerate() {
        let Some(choice) = catalog.choices.iter().find(|choice| choice.id == id) else {
            return Err(refused("DevLab doesn't know this choice.", id));
        };
        if selected[..index].contains(id) {
            return Err(refused("This choice is there twice.", id));
        }
        found.push(choice);
    }
    for category in &catalog.categories {
        let count = found.iter().filter(|c| c.category == category.id).count();
        if category.required && count == 0 {
            return Err(refused("A choice is missing.", category.label));
        }
        if !category.multiple && count > 1 {
            return Err(refused("Only one choice is possible.", category.label));
        }
    }
    let is_chosen = |id: &str| found.iter().any(|choice| choice.id == id);
    for choice in &found {
        for rule in &choice.needs {
            if !rule.any_of.iter().any(|id| is_chosen(id)) {
                return Err(refused(rule.reason.as_str(), choice.id));
            }
        }
        // Checked for every choice, so it works in both directions.
        if let Some(rule) = choice.conflicts.iter().find(|rule| is_chosen(rule.with)) {
            return Err(refused(rule.reason.as_str(), choice.id));
        }
    }
    Ok(())
}

/// The set of the catalog with exactly these choices, in any order.
fn find_set<'a>(catalog: &'a Catalog, selected: &[String]) -> Option<&'a TestedSet> {
    catalog.sets.iter().find(|set| {
        set.choices.len() == selected.len()
            && set
                .choices
                .iter()
                .all(|id| selected.iter().any(|s| s == id))
    })
}

/// Checks the ids from the webview. Only a tested set can be created, even if no rule is
/// against another one.
pub fn resolve(selected: &[String]) -> AppResult<Template> {
    resolve_in(catalog(), selected)
}

fn resolve_in(catalog: &Catalog, selected: &[String]) -> AppResult<Template> {
    check(catalog, selected)?;
    let set = find_set(catalog, selected).ok_or_else(|| {
        refused(
            "This combination wasn't tested, so DevLab doesn't create it.",
            &selected.join(", "),
        )
    })?;
    let chosen = |category: &str| {
        let mut choices = catalog.choices.iter();
        choices
            .find(|choice| choice.category == category && set.choices.contains(&choice.id))
            .map(|choice| choice.id)
    };
    let base = chosen(BASE).ok_or_else(|| refused("A choice is missing.", BASE))?;
    let has_styles = TEMPLATES
        .iter()
        .any(|template| template.id == base && !template.styles.is_empty());
    let style = chosen(CSS).or(has_styles.then_some(styles::NONE));
    let ui = ui_libraries::ALL
        .into_iter()
        .find(|ui| set.choices.contains(&ui.id()));
    let tools = code_tools::ALL
        .into_iter()
        .filter(|tool| set.choices.contains(&tool.id()))
        .collect();
    let manager = package_managers::ALL
        .into_iter()
        .find(|manager| set.choices.contains(&manager.id()));
    templates::find(base, style)?
        .with_ui(ui)?
        .with_tools(tools)?
        .with_manager(manager)
}

#[cfg(test)]
#[path = "catalog_tests.rs"]
mod tests;
