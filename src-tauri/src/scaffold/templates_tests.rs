use super::*;

#[test]
fn only_knows_its_own_ids() {
    for id in ["", "console", "react ", "--help", "../x", "create-vite"] {
        assert!(find(id, None).is_err(), "{id:?}");
    }
    for style in [None, Some(""), Some("sass"), Some("--tailwind")] {
        assert!(find("react", style).is_err(), "{style:?}");
    }
    for id in ["dotnet-console", "tauri-react"] {
        assert!(find(id, None).is_ok());
        for style in ["none", "tailwind"] {
            assert!(find(id, Some(style)).is_err(), "{id} {style}");
        }
    }
}

#[test]
fn every_choice_can_be_made() {
    let mut ids: Vec<_> = TEMPLATES.iter().map(|template| template.id).collect();
    ids.sort_unstable();
    ids.dedup();
    assert_eq!(ids.len(), TEMPLATES.len());

    for template in TEMPLATES.iter().filter(|t| !t.styles.is_empty()) {
        assert_eq!(template.styles[0].id, styles::NONE);
        for style in template.styles {
            let choice = find(template.id, Some(style.id)).unwrap();
            let by_tool = choice.args("app").iter().any(|arg| {
                let arg = arg.as_str();
                arg == "--tailwind" || arg == "--style=tailwind"
            });
            let by_devlab = !choice.edits().is_empty();
            // Exactly one of them adds it, or neither for "none".
            let wanted = style.id != styles::NONE;
            assert_eq!(by_tool ^ by_devlab, wanted, "{} {}", template.id, style.id);
            assert!(!(by_tool && by_devlab), "{} {}", template.id, style.id);
        }
    }
}

#[test]
fn npm_tools_never_install_ask_or_use_git() {
    for (id, style, needed) in [
        (
            "react",
            Some("none"),
            &["--no-interactive", "--no-immediate"][..],
        ),
        (
            "nextjs",
            Some("tailwind"),
            &["--skip-install", "--disable-git", "--yes", "--tailwind"],
        ),
        (
            "angular",
            Some("bootstrap"),
            &[
                "--skip-install",
                "--skip-git",
                "--interactive=false",
                "--style=css",
            ],
        ),
        (
            "tauri-react",
            None,
            &["--yes", "--identifier", "com.example.my-app"],
        ),
    ] {
        let choice = find(id, style).unwrap();
        let args = choice.args("my-app");
        for arg in needed {
            assert!(args.iter().any(|found| found == arg), "{id} {arg}");
        }
        assert!(args.iter().any(|found| found == "my-app"), "{id}");
        assert!(choice.package().is_some(), "{id}");
    }
    assert!(find("dotnet-console", None).unwrap().package().is_none());
}

#[test]
fn expo_runs_nothing_and_has_its_own_names() {
    for id in ["expo", "expo-blank"] {
        let choice = find(id, None).unwrap();
        assert!(choice.args("my-app").is_empty(), "{id}");
        assert!(!choice.package().unwrap().runs(), "{id}");
        assert_eq!(choice.changed_files(), ["app.json", "package.json"]);
        assert!(choice.check_name("react-native").is_err(), "{id}");
        assert!(choice.check_name("my-app").is_ok(), "{id}");
    }
    let react = find("react", Some("none")).unwrap();
    assert!(react.check_name("react-native").is_ok());
}

#[test]
fn a_gitignore_has_a_text_wherever_it_can_be_added() {
    for template in TEMPLATES {
        let style = template.styles.first().map(|style| style.id);
        let choice = find(template.id, style).unwrap();
        let offered = choice.basics().contains(&Basic::Gitignore);
        assert_eq!(offered, !choice.gitignore().is_empty(), "{}", template.id);
        // Expo's templates already have one.
        let license = choice.basics().contains(&Basic::License);
        assert_eq!(license, template.icon != "expo", "{}", template.id);
    }
}

#[test]
fn lists_the_files_that_devlab_changes() {
    let files = |id, style| find(id, style).unwrap().changed_files();
    assert_eq!(
        files("react", Some("tailwind")),
        ["package.json", "src/index.css", "vite.config.ts"]
    );
    assert_eq!(
        files("angular", Some("bootstrap")),
        ["angular.json", "package.json"]
    );
    assert!(files("nextjs", Some("tailwind")).is_empty());
    assert!(files("dotnet-console", None).is_empty());
}

/// The MAUI template already has a `.gitignore` (M32).
#[test]
fn maui_offers_only_what_its_template_lacks() {
    let maui = find("dotnet-maui", None).unwrap();
    assert_eq!(
        maui.basics(),
        [Basic::Readme, Basic::Editorconfig, Basic::License]
    );
    assert_eq!(maui.gitignore(), "");
    let console = find("dotnet-console", None).unwrap();
    assert!(console.basics().contains(&Basic::Gitignore));
}
