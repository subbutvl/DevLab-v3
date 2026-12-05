use super::*;
use std::collections::BTreeSet;

fn ids(choices: &[&str]) -> Vec<String> {
    choices.iter().map(|id| (*id).to_string()).collect()
}

/// Every subset with up to seven choices. A valid one has at most six, such as React with
/// Tailwind CSS, shadcn/ui, Prettier, Zod and pnpm.
fn small_selections() -> Vec<Vec<String>> {
    let all: Vec<_> = catalog().choices.iter().map(|choice| choice.id).collect();
    let mut selections = vec![Vec::new()];
    let mut start = 0;
    for _ in 0..7 {
        let end = selections.len();
        for index in start..end {
            let selected: Vec<&str> = selections[index].clone();
            let last = selected.last().map(|id| all.iter().position(|a| a == id));
            let next = last.flatten().map_or(0, |position| position + 1);
            for id in &all[next..] {
                selections.push(selected.iter().copied().chain([*id]).collect());
            }
        }
        start = end;
    }
    selections.iter().map(|selected| ids(selected)).collect()
}

/// Not only by the rules, and not only by the list: both have to allow it.
#[test]
fn the_rules_allow_exactly_the_tested_sets() {
    let key = |selected: &[String]| selected.iter().cloned().collect::<BTreeSet<_>>();
    let allowed: BTreeSet<_> = small_selections()
        .iter()
        .filter(|selected| check(catalog(), selected).is_ok())
        .map(|selected| key(selected))
        .collect();
    let tested: BTreeSet<_> = catalog()
        .sets
        .iter()
        .map(|set| key(&ids(&set.choices)))
        .collect();
    assert_eq!(allowed, tested);
    // Three CSS choices each, with the code tools: 4 for React, 8 for Vue and Svelte, 4 for
    // Angular and 6 for Next.js. Tauri without and with three UI libraries, and both Expo
    // templates, each with 4 mixes of Prettier and Zod. Then five for .NET, and Electron.
    let tauri = 4 * 4;
    let expo = 2 * 4;
    let with_npm = 3 * (4 + 8 + 8 + 4 + 6) + tauri + expo + 5 + 1;
    // React with each UI library and its CSS framework, with the code tools.
    let with_ui = 4 * 4;
    // pnpm and Yarn, for React, Next.js, Tauri and Expo, and with the UI libraries.
    let with_others = 2 * (3 * (4 + 6) + tauri + expo + with_ui);
    assert_eq!(tested.len(), with_npm + with_ui + with_others);
    assert_eq!((with_npm, with_ui, with_others), (120, 16, 140));
    assert_eq!(catalog().sets.len(), tested.len());
    assert_eq!(allowed.iter().map(BTreeSet::len).max(), Some(6));
}

#[test]
fn every_set_is_the_same_project_as_before() {
    let mut seen = 0;
    for template in TEMPLATES {
        let styles: Vec<_> = if template.styles.is_empty() {
            vec![None]
        } else {
            template.styles.iter().map(|style| Some(style.id)).collect()
        };
        for style in styles {
            let before = templates::find(template.id, style).unwrap();
            let mut choices = ids(&[template.id]);
            choices.extend(style.filter(|s| *s != styles::NONE).map(str::to_string));
            // In any order.
            for _ in 0..2 {
                let now = resolve(&choices).unwrap();
                assert_eq!(now.args("my-app"), before.args("my-app"), "{choices:?}");
                assert_eq!(now.edits(), before.edits(), "{choices:?}");
                assert_eq!(now.basics(), before.basics(), "{choices:?}");
                assert_eq!(now.gitignore(), before.gitignore(), "{choices:?}");
                let package = |choice: &Template| choice.package().map(|p| p.name);
                assert_eq!(package(&now), package(&before), "{choices:?}");
                choices.reverse();
            }
            seen += 1;
        }
    }
    // The others have code tools or a UI library.
    let with_tools = |set: &&TestedSet| {
        let mut tools = code_tools::ALL.iter();
        let mut libraries = ui_libraries::ALL.iter();
        tools.any(|tool| set.choices.contains(&tool.id()))
            || libraries.any(|ui| set.choices.contains(&ui.id()))
    };
    let with_manager = |set: &&TestedSet| {
        let mut managers = package_managers::ALL.iter();
        managers.any(|manager| set.choices.contains(&manager.id()))
    };
    let (managers, npm): (Vec<_>, Vec<_>) = catalog().sets.iter().partition(with_manager);
    let others = npm.iter().filter(|set| with_tools(set)).count();
    assert_eq!((seen, others, managers.len()), (24, 112, 140));
    assert_eq!(seen + others + managers.len(), catalog().sets.len());
}

#[test]
fn the_package_manager_comes_from_the_choices() {
    for manager in package_managers::ALL {
        let choice = resolve(&ids(&[manager.id(), "zod", "react"])).unwrap();
        let plain = resolve(&ids(&["react", "zod"])).unwrap();
        assert_eq!(choice.edits().len(), plain.edits().len() + 1);
        assert_eq!(choice.args("my-app"), plain.args("my-app"));
    }
    let tauri = resolve(&ids(&["tauri-react", "pnpm"])).unwrap();
    assert_eq!(
        tauri.changed_files(),
        ["package.json", "src-tauri/tauri.conf.json"]
    );
}

/// The card for "nothing" is only shown. Rust doesn't know it as a choice.
#[test]
fn nothing_is_not_a_choice() {
    let labels: Vec<_> = catalog()
        .categories
        .iter()
        .filter_map(|category| category.none.as_ref().map(|none| none.label))
        .collect();
    assert_eq!(
        labels,
        ["No CSS framework", "No UI library", "No code tools", "npm"]
    );
    for category in &catalog().categories {
        // A required one always needs a real choice, and an empty one isn't shown.
        assert!(!(category.required && category.none.is_some()));
        let mut choices = catalog().choices.iter();
        assert!(choices.any(|choice| choice.category == category.id));
    }
    for id in ["npm", "none", "No CSS framework"] {
        assert!(resolve(&ids(&["react", id])).is_err(), "{id}");
    }
}

#[test]
fn code_tools_come_from_the_choices() {
    let selected = ids(&["zod", "vue", "prettier", "bootstrap", "eslint"]);
    let choice = resolve(&selected).unwrap();
    let files: Vec<_> = choice.new_files().iter().map(|new| new.file).collect();
    assert_eq!(
        files,
        [".prettierignore", ".prettierrc", "eslint.config.js"]
    );
    assert_eq!(choice.changed_files(), ["package.json", "src/main.ts"]);
    let set = find_set(catalog(), &selected).unwrap();
    assert_eq!(set.adds, files);

    let plain = resolve(&ids(&["vue", "bootstrap"])).unwrap();
    assert!(plain.new_files().is_empty());
    let biome = resolve(&ids(&["nextjs", "biome"])).unwrap();
    assert!(biome.args("my-app").contains(&"--biome".to_string()));
}

#[test]
fn the_ui_library_comes_from_the_choices() {
    let selected = ids(&["pnpm", "shadcn", "react", "prettier", "tailwind"]);
    let choice = resolve(&selected).unwrap();
    let files: Vec<_> = choice.new_files().iter().map(|new| new.file).collect();
    assert_eq!(
        files,
        [
            ".prettierignore",
            ".prettierrc",
            "components.json",
            "src/lib/utils.ts"
        ]
    );
    // The version for pnpm.
    assert_eq!(
        choice.new_files()[0].text,
        "pnpm-lock.yaml
"
    );
    assert_eq!(
        choice.changed_files(),
        [
            "package.json",
            "src/App.css",
            "src/index.css",
            "tsconfig.app.json",
            "tsconfig.json",
            "vite.config.ts"
        ]
    );
    let set = find_set(catalog(), &selected).unwrap();
    assert_eq!(set.adds, files);
    let tailwind = resolve(&ids(&["react", "tailwind"])).unwrap();
    assert_eq!(choice.args("my-app"), tailwind.args("my-app"));
    for ui in ["material-ui", "chakra-ui", "mantine"] {
        let choice = resolve(&ids(&["react", ui])).unwrap();
        assert_eq!(
            choice.changed_files(),
            ["package.json", "src/main.tsx"],
            "{ui}"
        );
        assert!(choice.new_files().is_empty(), "{ui}");
    }
}

#[test]
fn says_which_css_framework_a_ui_library_needs() {
    let refused = |selected: &[&str]| resolve(&ids(selected)).unwrap_err().message;
    assert_eq!(
        refused(&["react", "shadcn"]),
        "shadcn/ui needs Tailwind CSS."
    );
    assert_eq!(
        refused(&["react", "bootstrap", "shadcn"]),
        "shadcn/ui needs Tailwind CSS."
    );
    assert_eq!(
        refused(&["react", "tailwind", "material-ui"]),
        "Material UI has its own styles, so it can't be combined with Tailwind CSS."
    );
    assert_eq!(
        refused(&["bootstrap", "react", "mantine"]),
        "Mantine has its own styles, so it can't be combined with Bootstrap."
    );
    assert_eq!(
        refused(&["tauri-react", "shadcn"]),
        "shadcn/ui needs React. Tauri has no choice of CSS framework yet, and the other projects weren't tested yet."
    );
    assert_eq!(
        refused(&["vue", "chakra-ui"]),
        "Chakra UI needs React or Tauri with React. It wasn't tested with the other projects yet."
    );
    assert_eq!(
        refused(&["react", "mantine", "chakra-ui"]),
        "Only one choice is possible."
    );
}

#[test]
fn an_npm_set_without_its_files_is_not_tested() {
    // Vue doesn't have Biome, and there are no files for it.
    let tools = vec![CodeTool::Biome];
    assert!(tested_set("vue", Some(styles::NONE), None, tools, None).is_none());
    // Both work with Next.js alone, but there's no list for them together.
    let tools = vec![CodeTool::Prettier, CodeTool::Biome];
    let next = templates::find("nextjs", Some(styles::NONE)).unwrap();
    assert!(next.with_tools(tools.clone()).is_ok());
    assert!(tested_set("nextjs", Some(styles::NONE), None, tools, None).is_none());
    // Vue can only have npm.
    let pnpm = Some(PackageManager::Pnpm);
    assert!(tested_set("vue", Some(styles::NONE), None, Vec::new(), pnpm).is_none());
}

#[test]
fn refuses_everything_else() {
    for bad in [
        &[][..],
        &["tailwind"],
        &["none"],
        &["react", "none"],
        &["react", "react"],
        &["react", "vue"],
        &["react", "tailwind", "bootstrap"],
        &["react", "tailwind", "tailwind"],
        &["tauri-react", "tailwind"],
        &["dotnet-console", "bootstrap"],
        &["react", "pnpm", "yarn"],
        &["react", "pnpm", "pnpm"],
        &["vue", "pnpm"],
        &["svelte", "yarn"],
        &["angular", "pnpm"],
        &["dotnet-webapi", "pnpm"],
        &["pnpm"],
        &["react", "pnpm@11.25.0"],
        &["react", "eslint"],
        &["nextjs", "eslint"],
        &["angular", "prettier"],
        &["vue", "biome"],
        &["nextjs", "prettier", "biome"],
        &["nextjs", "biome", "biome"],
        &["electron-react", "zod"],
        &["electron-react", "prettier"],
        &["electron-react", "pnpm"],
        &["electron-react", "material-ui"],
        &["dotnet-maui", "pnpm"],
        &["dotnet-maui", "zod"],
        &["tauri-react", "shadcn"],
        &["tauri-react", "eslint"],
        &["expo", "material-ui"],
        &["expo-blank", "eslint"],
        &["dotnet-webapi", "prettier"],
        &["zod"],
        &["expo", "tailwind"],
        &["expo-blank", "bootstrap"],
        &["expo", "expo-blank"],
        &["expo-template-default"],
        &["react", "unknown"],
        &["React"],
        &["react "],
        &["react+tailwind"],
        &["--template"],
        &["../react"],
        &["{name}"],
        &[""],
    ] {
        assert!(resolve(&ids(bad)).is_err(), "{bad:?}");
    }
    let many = vec!["react".to_string(); 10_000];
    assert!(resolve(&many).is_err());
}

#[test]
fn says_why_a_choice_is_refused() {
    let error = resolve(&ids(&["tauri-react", "tailwind"])).unwrap_err();
    assert_eq!(
        error.message,
        "Tailwind CSS needs React, Vue, Svelte, Angular or Next.js."
    );
    assert_eq!(error.detail.as_deref(), Some("tailwind"));

    let reason = |selected: &[&str]| resolve(&ids(selected)).unwrap_err().message;
    assert!(reason(&["react", "eslint"]).starts_with(
        "ESLint needs Vue, Svelte or Angular. Next.js already has it. React has Oxlint,"
    ));
    assert_eq!(
        reason(&["angular", "prettier"]),
        "Prettier needs React, Vue, Svelte, Next.js, Tauri with React, Expo or Expo (blank). Angular already has it."
    );
    assert_eq!(
        reason(&["nextjs", "prettier", "biome"]),
        "Biome already formats the code, so it can't be combined with Prettier."
    );
    assert!(reason(&["svelte", "biome"]).starts_with("Biome needs Next.js. It doesn't fully"));
    // Expo can have Zod since M32, but Electron and .NET can't.
    assert_eq!(
        reason(&["electron-react", "zod"]),
        "Zod needs React, Vue, Svelte, Angular, Next.js, Tauri with React, Expo or Expo (blank)."
    );
    assert_eq!(
        reason(&["dotnet-maui", "zod"]),
        "Zod needs React, Vue, Svelte, Angular, Next.js, Tauri with React, Expo or Expo (blank)."
    );
    assert_eq!(
        reason(&["vue", "pnpm"]),
        "pnpm needs React, Next.js, Tauri with React, Expo or Expo (blank)."
    );
}

fn choice(id: &'static str, category: &'static str) -> Choice {
    Choice {
        id,
        category,
        group: "",
        label: id,
        description: "",
        icon: None,
        basics: &[],
        needs: Vec::new(),
        conflicts: Vec::new(),
    }
}

/// The same example as in `src/core/stack/stack.test.ts`.
fn example() -> Catalog {
    let category = |id, multiple, required| Category {
        id,
        label: id,
        multiple,
        required,
        none: None,
    };
    let needs = |any_of: &[&'static str], reason: &str| Needs {
        any_of: any_of.to_vec(),
        reason: reason.to_string(),
    };
    let conflict = |with, reason: &str| Conflict {
        with,
        reason: reason.to_string(),
    };
    Catalog {
        categories: vec![
            category("base", false, true),
            category("store", false, false),
            category("access", false, false),
            category("extras", true, false),
        ],
        choices: vec![
            choice("web", "base"),
            choice("phone", "base"),
            choice("table", "store"),
            choice("document", "store"),
            Choice {
                needs: vec![needs(&["table"], "Mapper needs Table.")],
                conflicts: vec![conflict("document", "Mapper doesn't work with Document.")],
                ..choice("mapper", "access")
            },
            Choice {
                needs: vec![
                    needs(&["table", "document"], "Login needs a store."),
                    needs(&["web"], "Login needs Web."),
                ],
                ..choice("login", "extras")
            },
            Choice {
                conflicts: vec![conflict("phone", "Paint is only for Web.")],
                ..choice("paint", "extras")
            },
            choice("checker", "extras"),
        ],
        presets: Vec::new(),
        sets: Vec::new(),
        notes: Vec::new(),
    }
}

/// The same examples as in `src/core/stack/stack.test.ts`, with the first problem.
#[test]
fn has_the_same_rules_as_the_page() {
    let catalog = example();
    for good in [
        &["web"][..],
        &["web", "table", "mapper", "login", "paint", "checker"],
        &["web", "document", "login"],
    ] {
        assert!(check(&catalog, &ids(good)).is_ok(), "{good:?}");
    }
    for (bad, message) in [
        (&[][..], "A choice is missing."),
        (&["web", "phone"], "Only one choice is possible."),
        (
            &["web", "checker", "checker"],
            "This choice is there twice.",
        ),
        (&["web", "evil"], "DevLab doesn't know this choice."),
        (&["phone", "login"], "Login needs a store."),
        (&["phone", "table", "login"], "Login needs Web."),
        (&["phone", "paint"], "Paint is only for Web."),
        (&["paint", "phone"], "Paint is only for Web."),
        (&["web", "document", "mapper"], "Mapper needs Table."),
    ] {
        let error = check(&catalog, &ids(bad)).unwrap_err();
        assert_eq!(error.message, message, "{bad:?}");
    }
}

#[test]
fn the_rules_alone_are_not_enough() {
    // No rule is against it, but it isn't on the list.
    let mut untested = catalog().clone();
    untested
        .sets
        .retain(|set| set.choices != ["react", "tailwind"]);
    let selected = ids(&["react", "tailwind"]);
    assert!(check(&untested, &selected).is_ok());
    let error = resolve_in(&untested, &selected).unwrap_err();
    assert!(error.message.contains("wasn't tested"), "{}", error.message);
    assert!(resolve_in(&untested, &ids(&["react"])).is_ok());
}

#[test]
fn the_catalog_has_no_mistakes() {
    let catalog = catalog();
    let mut seen = BTreeSet::new();
    for choice in &catalog.choices {
        assert!(seen.insert(choice.id), "{} is there twice", choice.id);
        assert!(!choice.label.is_empty() && !choice.description.is_empty());
        let mut categories = catalog.categories.iter();
        assert!(categories.any(|category| category.id == choice.category));
        // Only a base decides which basic files there are, and each one has a heading.
        let is_base = choice.category == BASE;
        assert_eq!(!choice.basics.is_empty(), is_base, "{}", choice.id);
        assert_eq!(!choice.group.is_empty(), is_base, "{}", choice.id);
    }
    for choice in &catalog.choices {
        for rule in &choice.needs {
            assert!(!rule.any_of.is_empty() && !rule.reason.is_empty());
            assert!(rule.any_of.iter().all(|id| seen.contains(id)));
        }
        for rule in &choice.conflicts {
            assert!(seen.contains(rule.with) && rule.with != choice.id);
        }
    }
}

#[test]
fn every_icon_exists() {
    let icons = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../public/stack-icons");
    // Every choice has one, and so do the options for "none" that name a tool.
    for choice in &catalog().choices {
        assert!(choice.icon.is_some(), "{} has no icon", choice.id);
    }
    let nones = catalog()
        .categories
        .iter()
        .filter_map(|category| category.none.as_ref()?.icon);
    for icon in catalog()
        .choices
        .iter()
        .filter_map(|choice| choice.icon)
        .chain(nones)
    {
        for theme in ["light", "dark"] {
            assert!(
                icons.join(format!("{icon}-{theme}.svg")).is_file(),
                "{icon} {theme}"
            );
        }
    }
}

#[test]
fn every_preset_can_be_created() {
    let mut seen = BTreeSet::new();
    let mut labels = BTreeSet::new();
    for preset in &catalog().presets {
        assert!(seen.insert(preset.id), "{} is there twice", preset.id);
        assert!(
            labels.insert(preset.label),
            "{} is there twice",
            preset.label
        );
        assert!(resolve(&ids(&preset.choices)).is_ok(), "{}", preset.id);
    }
    // Five since M27, and four for the newer choices (M33).
    assert_eq!(seen.len(), 9);
}

#[test]
fn the_preview_shows_every_set() {
    for set in &catalog().sets {
        let template = resolve(&ids(&set.choices)).unwrap();
        let text = set.commands.concat().join(" ");
        // A template is only downloaded. Otherwise, the preview shows what runs.
        let package = template.package();
        let copied = package.filter(|package| !package.runs());
        let expected = copied.map(|package| format!("{}@{}", package.name, package.version));
        assert_eq!(set.copies, expected);
        assert_eq!(text.contains(NAME), set.copies.is_none(), "{text}");
        assert!(!text.contains("latest") && !text.contains("npx"), "{text}");
        assert_eq!(set.changes, template.changed_files());
        // Only npm tools have an exact version, so only their files are known.
        let files = set.files.as_deref();
        assert_eq!(files.is_some(), template.package().is_some(), "{text}");
        let Some(files) = files else { continue };
        assert!(files.iter().any(|file| file == "package.json"));
        assert!(files.iter().all(|file| !file.starts_with(".git/")));
        for changed in set.changes.iter().chain(&set.adds) {
            assert!(files.iter().any(|file| file == changed), "{changed}");
        }
        // Otherwise, the preview would show a basic file twice.
        for basic in template.basics() {
            assert!(files.iter().all(|file| file != basic.file()));
        }
    }
    // No lists that nothing uses.
    let used = catalog().sets.iter().filter(|set| set.files.is_some());
    assert_eq!(used.count(), PROJECT_FILES.len());
}
