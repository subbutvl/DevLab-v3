use super::super::catalog;
use super::*;

fn titles(selected: &[&str]) -> Vec<&'static str> {
    let selected: Vec<_> = selected.iter().map(|id| (*id).to_string()).collect();
    let notes = for_choices(&selected);
    notes.iter().map(|note| note.title).collect()
}

#[test]
fn a_note_is_shown_if_all_its_choices_are_chosen() {
    let types = "The type check finds three errors";
    let internet = "Building needs the internet";
    let yarn = "Only Yarn 1.22 was tested";
    assert_eq!(titles(&["expo"]), [types]);
    assert_eq!(titles(&["yarn", "expo"]), [types, yarn]);
    assert_eq!(titles(&["nextjs", "tailwind", "yarn"]), [internet, yarn]);
    assert!(titles(&["expo-blank"]).is_empty());
    assert_eq!(titles(&["dotnet-maui"]), ["Needs the .NET MAUI workload"]);
    assert_eq!(
        titles(&["electron-react"]),
        ["Installing downloads Electron"]
    );
    assert!(titles(&["dotnet-console"]).is_empty());
    assert!(titles(&["react", "pnpm"]).is_empty());
    assert!(titles(&[]).is_empty());
}

#[test]
fn every_note_belongs_to_a_tested_set() {
    let catalog = catalog::catalog();
    for note in NOTES {
        assert!(!note.choices.is_empty(), "{}", note.title);
        assert!(!note.title.is_empty() && !note.text.is_empty());
        assert!(note.fix.iter().all(|step| !step.trim().is_empty()));
        let shown = |choices: &[&str]| note.choices.iter().all(|id| choices.contains(id));
        assert!(
            catalog.sets.iter().any(|set| shown(&set.choices)),
            "{}",
            note.title
        );
    }
    assert_eq!(catalog.notes, NOTES);
}

/// The edits in the note have to fit the template's version.
#[test]
fn the_fix_for_expo_is_for_the_version_that_was_tried() {
    assert_eq!(super::super::npm::EXPO_DEFAULT.version, "58.0.36");
    let note = NOTES.iter().find(|note| note.choices == ["expo"]).unwrap();
    let fix = note.fix.join("\n");
    for needed in [
        "/// <reference types=\"expo/types\" />",
        "src/components/app-tabs.web.tsx",
        "<Pressable {...(props as PressableProps)}",
    ] {
        assert!(fix.contains(needed), "{needed}");
    }
    // The file was created by hand. Starting the app to get it wasn't tried.
    assert!(!fix.contains("Start the app"), "{fix}");
}
