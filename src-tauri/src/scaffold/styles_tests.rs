use super::super::edits::apply;
use super::*;
use std::fs;

#[test]
fn package_json_stays_valid() {
    let package = r#"{
  "name": "my-app",
  "scripts": {
    "dev": "next dev"
  },
  "dependencies": {
    "next": "16.4.6",
    "react": "^19.3.1",
    "rxjs": "~7.8.0",
    "vue": "^3.5.44"
  },
  "devDependencies": {
    "@types/node": "^24.19.2",
    "typescript": "~6.0.3"
  }
}
"#;
    for edits in [
        TAILWIND_REACT,
        TAILWIND_VUE,
        TAILWIND_SVELTE,
        BOOTSTRAP_REACT,
        BOOTSTRAP_VUE,
        BOOTSTRAP_NEXT,
        BOOTSTRAP_ANGULAR,
    ] {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join(PACKAGE), package).unwrap();
        for edit in edits.iter().filter(|edit| edit.file == PACKAGE) {
            apply(dir.path(), std::slice::from_ref(edit), &[], "my-app").unwrap();
        }
        let text = fs::read_to_string(dir.path().join(PACKAGE)).unwrap();
        let json: serde_json::Value = serde_json::from_str(&text).unwrap();
        let added = [
            &json["dependencies"]["bootstrap"],
            &json["devDependencies"]["tailwindcss"],
        ];
        assert!(added.iter().any(|version| version.is_string()), "{text}");
    }
}
