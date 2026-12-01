use super::super::edits::apply;
use super::super::templates::{find, TEMPLATES};
use super::*;
use serde_json::Value;
use std::fs;

/// The lines of each real `package.json` that the edits need, and the ones around them.
fn package(web: Web) -> &'static str {
    match web {
        Web::React => {
            r#"{
  "scripts": {
    "dev": "vite",
    "lint": "oxlint",
    "preview": "vite preview"
  },
  "dependencies": {
    "react": "^19.3.1",
    "react-dom": "^19.3.1"
  },
  "devDependencies": {
    "@types/node": "^24.19.2",
    "@types/react-dom": "^19.3.0",
    "typescript": "~7.0.2",
    "vite": "^8.3.6"
  }
}
"#
        }
        Web::Vue => {
            r#"{
  "scripts": {
    "dev": "vite",
    "preview": "vite preview"
  },
  "dependencies": {
    "vue": "^3.5.44"
  },
  "devDependencies": {
    "@types/node": "^24.19.2",
    "typescript": "~6.0.3",
    "vue-tsc": "^3.3.14"
  }
}
"#
        }
        Web::Svelte => {
            r#"{
  "scripts": {
    "dev": "vite",
    "preview": "vite preview",
    "check": "svelte-check"
  },
  "devDependencies": {
    "@types/node": "^24.19.2",
    "typescript": "~6.0.3",
    "vite": "^8.3.6"
  }
}
"#
        }
        Web::Angular => {
            r#"{
  "scripts": {
    "build": "ng build",
    "watch": "ng build --watch --configuration development",
    "test": "ng test"
  },
  "dependencies": {
    "rxjs": "~7.8.0",
    "tslib": "^2.3.0"
  },
  "devDependencies": {
    "prettier": "^3.8.1",
    "typescript": "~6.0.2"
  }
}
"#
        }
        Web::Next => {
            r#"{
  "scripts": {
    "dev": "next dev",
    "start": "next start",
    "lint": "eslint"
  },
  "dependencies": {
    "next": "16.4.6",
    "react": "19.3.0",
    "react-dom": "19.3.0"
  },
  "devDependencies": {
    "@types/react-dom": "^19",
    "eslint": "^9",
    "eslint-config-next": "16.4.6",
    "typescript": "^5"
  }
}
"#
        }
    }
}

#[test]
fn every_combination_fits_together() {
    let mut seen = 0;
    for template in TEMPLATES {
        let Some(web) = template.web() else {
            assert!(template.styles.is_empty(), "{}", template.id);
            continue;
        };
        for style in template.styles {
            for mask in 0..16_u8 {
                let tools: Vec<_> = ALL
                    .into_iter()
                    .enumerate()
                    .filter(|(index, tool)| mask & (1 << index) != 0 && tool.works_with(web))
                    .map(|(_, tool)| tool)
                    .collect();
                let choice = find(template.id, Some(style.id))
                    .unwrap()
                    .with_tools(tools.clone())
                    .unwrap();
                let label = format!("{} {} {tools:?}", template.id, style.id);
                let dir = tempfile::tempdir().unwrap();
                // With Biome, `create-next-app` writes another script.
                let before = if tools.contains(&CodeTool::Biome) {
                    package(web).replace("\"lint\": \"eslint\"", "\"lint\": \"biome check\"")
                } else {
                    package(web).to_string()
                };
                fs::write(dir.path().join(PACKAGE), before).unwrap();
                // The other files are only changed by the CSS framework.
                let edits = choice.edits();
                let edits = edits.into_iter().filter(|edit| edit.file == PACKAGE);
                apply(dir.path(), edits, &choice.new_files(), "my-app").expect(&label);

                let text = fs::read_to_string(dir.path().join(PACKAGE)).unwrap();
                let json: Value = serde_json::from_str(&text).expect(&label);
                let has = |tool| tools.contains(&tool);
                let zod = json["dependencies"]["zod"].is_string();
                assert_eq!(zod, has(CodeTool::Zod), "{label}");
                let format = json["scripts"]["format"].is_string();
                assert_eq!(format, has(CodeTool::Prettier), "{label}");
                // Two scripts with the same name would be valid JSON, but one would be lost.
                for name in ["\"lint\": ", "\"format\": ", "\"zod\": ", "\"prettier\": "] {
                    assert!(text.matches(name).count() <= 1, "{label} {name}");
                }
                let dev = &json["devDependencies"];
                if has(CodeTool::Eslint) {
                    assert_eq!(json["scripts"]["lint"], "eslint .", "{label}");
                    assert!(dev["typescript-eslint"].is_string(), "{label}");
                }
                if has(CodeTool::Prettier) {
                    assert!(dev["prettier"].is_string(), "{label}");
                }
                for new in choice.new_files() {
                    assert!(dir.path().join(new.file).is_file(), "{label}");
                }
                seen += 1;
            }
        }
    }
    assert_eq!(seen, 5 * 3 * 16);
}

#[test]
fn only_works_where_it_was_tested() {
    let works = |tool: CodeTool| {
        [Web::React, Web::Vue, Web::Svelte, Web::Angular, Web::Next].map(|web| tool.works_with(web))
    };
    assert_eq!(works(CodeTool::Eslint), [false, true, true, true, false]);
    assert_eq!(works(CodeTool::Prettier), [true, true, true, false, true]);
    assert_eq!(works(CodeTool::Biome), [false, false, false, false, true]);
    assert_eq!(works(CodeTool::Zod), [true; 5]);

    let react = || find("react", Some("none")).unwrap();
    assert!(react().with_tools(vec![CodeTool::Eslint]).is_err());
    assert!(react().with_tools(vec![CodeTool::Zod]).is_ok());
    // Not a web project.
    for id in ["tauri-react", "expo", "dotnet-console"] {
        let choice = find(id, None).unwrap();
        assert!(choice.with_tools(vec![CodeTool::Zod]).is_err(), "{id}");
    }
}

#[test]
fn each_tool_has_its_own_parts() {
    for web in [Web::React, Web::Vue, Web::Svelte, Web::Angular, Web::Next] {
        for tool in ALL {
            let (files, edits) = (tool.files(web), tool.edits(web, false));
            let label = format!("{tool:?} {web:?}");
            let works = tool.works_with(web);
            assert_eq!(!edits.is_empty(), works, "{label}");
            // `create-next-app` creates the file for Biome.
            let has_files = works && !matches!(tool, CodeTool::Biome | CodeTool::Zod);
            assert_eq!(!files.is_empty(), has_files, "{label}");
            for new in files {
                // In the project's own folder, with an end of line.
                assert!(!new.file.contains(['/', '\\']), "{label}");
                assert!(new.text.ends_with('\n') && !new.text.contains('\r'));
            }
        }
    }
    for (tool, web) in [
        (CodeTool::Prettier, Web::Svelte),
        (CodeTool::Prettier, Web::React),
        (CodeTool::Prettier, Web::Next),
    ] {
        let settings = tool.files(web).iter().find(|f| f.file == ".prettierrc");
        let json: Value = serde_json::from_str(settings.unwrap().text).unwrap();
        let svelte = json["plugins"][0] == "prettier-plugin-svelte";
        assert_eq!(svelte, web == Web::Svelte);
    }
}

#[test]
fn biome_replaces_eslint_in_nextjs() {
    let next = || find("nextjs", Some("tailwind")).unwrap();
    let has = |args: &[String], wanted: &str| args.iter().any(|arg| arg == wanted);
    let args = next().args("my-app");
    assert!(has(&args, "--eslint") && !has(&args, "--biome"));
    let biome = next().with_tools(vec![CodeTool::Biome]).unwrap();
    let args = biome.args("my-app");
    assert!(has(&args, "--biome") && !has(&args, "--eslint"));
    assert!(biome.new_files().is_empty());
}

/// On Windows, `create-next-app` ends the file with a Windows line end, which Biome reports
/// as an error. So a new project didn't pass its own check.
#[test]
fn biome_accepts_the_line_ends_of_a_new_project() {
    for style in ["none", "tailwind", "bootstrap"] {
        for tools in [vec![CodeTool::Biome], vec![CodeTool::Biome, CodeTool::Zod]] {
            let choice = find("nextjs", Some(style)).unwrap();
            let choice = choice.with_tools(tools).unwrap();
            let text = package(Web::Next)
                .replace("\"lint\": \"eslint\"", "\"lint\": \"biome check\"")
                .replace("}\n}\n", "}\n}\r\n");
            assert!(text.ends_with("\r\n"));
            let dir = tempfile::tempdir().unwrap();
            fs::write(dir.path().join(PACKAGE), text).unwrap();
            let edits = choice.edits();
            let edits = edits.into_iter().filter(|edit| edit.file == PACKAGE);
            apply(dir.path(), edits, &[], "my-app").unwrap();
            let text = fs::read_to_string(dir.path().join(PACKAGE)).unwrap();
            assert!(!text.contains('\r'), "{style}");
            assert!(text.contains("\"lint\": \"biome check\""), "{style}");
            assert!(choice.changed_files().contains(&PACKAGE), "{style}");
        }
    }
}

#[test]
fn biome_has_to_be_set_up_by_the_tool() {
    let biome = find("nextjs", Some("none")).unwrap();
    let biome = biome.with_tools(vec![CodeTool::Biome]).unwrap();
    let dir = tempfile::tempdir().unwrap();
    // It has ESLint instead.
    fs::write(dir.path().join(PACKAGE), package(Web::Next)).unwrap();
    assert!(apply(dir.path(), biome.edits(), &[], "my-app").is_err());
}
