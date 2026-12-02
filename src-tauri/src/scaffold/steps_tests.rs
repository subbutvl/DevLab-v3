use super::super::basics::{Basic, Basics, License};
use super::super::templates::find;
use super::super::{catalog, create, edits, styles};
use super::*;
use tauri::async_runtime::block_on;

fn npm_tool(choice: &Choice) -> Tool {
    Tool::Npm {
        node: tools::Node {
            program: PathBuf::from("/a folder/node"),
            version: "26.7.0".to_string(),
            npm_cli: PathBuf::from("npm-cli.js"),
        },
        package: choice.package().unwrap(),
    }
}

#[test]
fn installs_the_tool_and_then_runs_its_own_file() {
    let choice = find("react", Some("none")).unwrap();
    let tool = npm_tool(&choice);
    let base = Path::new("base");
    let commands = tool.commands(&choice, base, "my-app");
    assert_eq!(commands.len(), 2);
    assert!(commands
        .iter()
        .all(|command| command[0] == "/a folder/node"));
    assert_eq!(commands[0][1..3], ["npm-cli.js", "ci"]);
    let script = choice.package().unwrap().script(base).unwrap();
    assert_eq!(commands[1][1], script.display().to_string());
    assert_eq!(commands[1][2..], choice.args("my-app"));
    assert_eq!(tool.label(), "create-vite 9.3.4 with Node.js 26.7.0");
    // Nothing uses npx, or the newest version.
    let all = commands.concat();
    assert!(!all
        .iter()
        .any(|arg| arg.contains("npx") || arg.contains("latest")));
}

#[test]
fn the_question_shows_every_command() {
    let choice = find("angular", Some("tailwind")).unwrap();
    let tool = npm_tool(&choice);
    let commands = tool.commands(&choice, Path::new("base"), "my-app");
    let download = tool.download().unwrap();
    let text = confirmation(&download, &commands);
    assert!(
        text.contains("@angular/cli 22.3.0 (up to 117 packages)"),
        "{text}"
    );
    assert!(text.contains("\"/a folder/node\" npm-cli.js ci --ignore-scripts"));
    assert!(text.contains("--style=tailwind"));
    for part in commands.concat() {
        assert!(text.contains(&part), "{part}");
    }
}

#[test]
fn a_template_is_only_downloaded() {
    for (id, name) in [
        ("expo", "expo-template-default"),
        ("expo-blank", "expo-template-blank-typescript"),
    ] {
        let choice = find(id, None).unwrap();
        let tool = npm_tool(&choice);
        let commands = tool.commands(&choice, Path::new("base"), "my-app");
        assert_eq!(commands.len(), 1);
        assert_eq!(
            commands[0][..4],
            ["/a folder/node", "npm-cli.js", "ci", "--ignore-scripts"]
        );
        let download = tool.download().unwrap();
        assert!(!download.runs);
        let question = Question::new(&download, &commands);
        assert_eq!(question.title, "Download this template?");
        assert_eq!(question.accept, "Download");
        let text = question.text;
        assert!(
            text.contains(&format!("{name} 58.0.36 (1 package)")),
            "{text}"
        );
        assert!(text.contains("no code from it runs now"), "{text}");
        assert!(!text.contains("then run it"), "{text}");
    }
    // A tool still says that it runs.
    let choice = find("react", Some("none")).unwrap();
    let tool = npm_tool(&choice);
    let question = Question::new(&tool.download().unwrap(), &[]);
    assert_eq!(question.title, "Download and run this tool?");
    assert_eq!(question.accept, "Download and run");
    assert!(question.text.contains("then run it"));
}

#[test]
fn copies_only_templates() {
    let dir = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(dir.path()).unwrap();
    // Not installed, so it can't be copied. Nothing is created.
    let choice = find("expo", None).unwrap();
    assert!(npm_tool(&choice)
        .copy_template(&base, &base, "my-app")
        .is_err());
    let choice = find("react", Some("none")).unwrap();
    npm_tool(&choice)
        .copy_template(&base, &base, "my-app")
        .unwrap();
    assert!(!base.join("my-app").exists());
}

#[test]
fn dotnet_downloads_nothing() {
    let choice = find("dotnet-console", None).unwrap();
    let tool = Tool::Dotnet {
        program: PathBuf::from("dotnet"),
        version: "11.0.100".to_string(),
    };
    assert_eq!(tool.download(), None);
    assert_eq!(tool.label(), ".NET SDK 11.0.100");
    let commands = tool.commands(&choice, Path::new("base"), "my-app");
    assert_eq!(commands.len(), 1);
    assert_eq!(commands[0][..3], ["dotnet", "new", "console"]);
}

/// Needs Node.js and the network, so it isn't part of CI. Creates every npm project for
/// real, like `scaffold_create` after the native question. Set `DEVLAB_KEEP_PROJECTS` to an
/// existing folder to keep them.
#[test]
#[ignore = "needs Node.js and the network"]
fn creates_every_npm_project() {
    let dir = tempfile::tempdir().unwrap();
    let top = dunce::canonicalize(dir.path()).unwrap();
    let base = top.join("data");
    let root = match std::env::var_os("DEVLAB_KEEP_PROJECTS") {
        Some(keep) => dunce::canonicalize(keep).unwrap(),
        None => top.clone(),
    };
    for set in &catalog::catalog().sets {
        let choices: Vec<_> = set.choices.iter().map(|id| (*id).to_string()).collect();
        let choice = catalog::resolve(&choices).unwrap();
        if choice.package().is_none() {
            continue;
        }
        let has = |id: &str| set.choices.contains(&id);
        let style = [styles::TAILWIND, styles::BOOTSTRAP]
            .into_iter()
            .find(|id| has(id));
        // Names such as "react-none" and "vue-tailwind-eslint-zod".
        let tools = set.choices.iter().skip(1).filter(|id| Some(**id) != style);
        let name = [set.choices[0], style.unwrap_or(styles::NONE)]
            .into_iter()
            .chain(tools.copied())
            .collect::<Vec<_>>()
            .join("-");
        let tool = block_on(Tool::find(&choice, &base, &[])).unwrap();
        tool.prepare(&base).unwrap();
        let workspace = create::create_workspace(&base, tool.refused()).unwrap();
        let cancel = Notify::new();
        let on_line = |line: String| println!("{name}: {line}");
        let run = tool.run(&choice, &base, &workspace.dir, &name, &cancel, &on_line);
        block_on(run).unwrap();
        tool.copy_template(&base, &workspace.dir, &name).unwrap();
        create::check_result(&workspace, &name).unwrap();
        edits::apply(
            &workspace.dir.join(&name),
            choice.edits(),
            &choice.new_files(),
            &name,
        )
        .unwrap();
        // The preview shows exactly these files.
        let mut files = files_in(&workspace.dir.join(&name));
        files.sort();
        assert_eq!(set.files.as_ref(), Some(&files), "{name}");
        // None of the files that this template offers come from its tool.
        let offered = |basic| choice.basics().contains(&basic);
        let basics = Basics {
            readme: offered(Basic::Readme).then(String::new),
            gitignore: offered(Basic::Gitignore),
            editorconfig: offered(Basic::Editorconfig),
            license: offered(Basic::License).then_some(License::Apache),
        };
        basics.check(choice.basics()).unwrap();
        let dir = workspace.dir.join(&name);
        let kept = basics.write(&dir, &name, choice.gitignore()).unwrap();
        assert!(kept.is_empty(), "{name}: {kept:?}");
        for file in ["README.md", ".gitignore", ".editorconfig", "LICENSE"] {
            assert!(dir.join(file).is_file(), "{name}: {file}");
        }
        let created = create::check_result(&workspace, &name).unwrap();
        let target = create::check_target(&root, "", &name).unwrap();
        create::place(&workspace, &name, &created, &target).unwrap();

        assert!(target.join("package.json").is_file(), "{name}");
        assert!(!target.join("node_modules").exists(), "{name}");
        assert!(!target.join(".git").exists(), "{name}");
        let text = std::fs::read_to_string(target.join("package.json")).unwrap();
        for (id, package) in [
            (styles::TAILWIND, "\"tailwindcss\""),
            (styles::BOOTSTRAP, "\"bootstrap\""),
            ("zod", "\"zod\""),
            ("biome", "\"@biomejs/biome\""),
            ("material-ui", "\"@mui/material\""),
            ("chakra-ui", "\"@chakra-ui/react\""),
            ("mantine", "\"@mantine/core\""),
            ("shadcn", "\"shadcn\""),
        ] {
            assert_eq!(text.contains(package), has(id), "{name} {package}");
        }
    }
}

/// Every file in `dir`, relative to it, with `/`.
fn files_in(dir: &Path) -> Vec<String> {
    let mut found = Vec::new();
    for entry in std::fs::read_dir(dir).unwrap() {
        let entry = entry.unwrap();
        let name = entry.file_name().into_string().unwrap();
        if entry.file_type().unwrap().is_dir() {
            let inner = files_in(&entry.path());
            found.extend(inner.iter().map(|file| format!("{name}/{file}")));
        } else {
            found.push(name);
        }
    }
    found
}
