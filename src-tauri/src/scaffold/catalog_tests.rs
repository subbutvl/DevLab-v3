use super::*;
use std::collections::BTreeSet;

fn ids(choices: &[&str]) -> Vec<String> {
    choices.iter().map(|id| (*id).to_string()).collect()
}

/// Every subset with up to three choices. With two categories that allow one choice each,
/// no larger one can be valid.
fn small_selections() -> Vec<Vec<String>> {
    let all: Vec<_> = catalog().choices.iter().map(|choice| choice.id).collect();
    let mut selections = vec![Vec::new()];
    for (i, a) in all.iter().enumerate() {
        selections.push(ids(&[a]));
        for (j, b) in all.iter().enumerate().skip(i + 1) {
            selections.push(ids(&[a, b]));
            for c in all.iter().skip(j + 1) {
                selections.push(ids(&[a, b, c]));
            }
        }
    }
    selections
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
    // Five web templates with three CSS choices each, Tauri, two for Expo, and four for
    // .NET.
    assert_eq!(tested.len(), 22);
    assert_eq!(catalog().sets.len(), 22);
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
    assert_eq!(seen, catalog().sets.len());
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
    for icon in catalog().choices.iter().filter_map(|choice| choice.icon) {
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
    for preset in &catalog().presets {
        assert!(seen.insert(preset.id), "{} is there twice", preset.id);
        assert!(resolve(&ids(&preset.choices)).is_ok(), "{}", preset.id);
    }
    assert!(!seen.is_empty());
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
        for changed in &set.changes {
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
