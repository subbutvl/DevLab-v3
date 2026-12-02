//! Known problems of new projects, and what they need (ADR-0012 §4). A problem is only
//! allowed if its fix was tried, exactly as the note says, and works. They're shown before
//! anything is created.

use serde::Serialize;

/// Shown if all of `choices` are chosen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub choices: &'static [&'static str],
    pub title: &'static str,
    /// What happens, or what is needed.
    pub text: &'static str,
    /// How to fix it, one step each. Empty if it's only information.
    pub fix: &'static [&'static str],
}

pub const NOTES: &[Note] = &[
    // Tried in M30 with the template 58.0.36: the type check finds no errors any more, and
    // the web version is still built.
    Note {
        choices: &["expo"],
        title: "The type check finds three errors",
        text: "They come from Expo's template. The app's bundles for Android, iOS and the web can still be created.",
        fix: &[
            "Create the file expo-env.d.ts next to package.json, with this line: /// <reference types=\"expo/types\" />",
            "In src/components/app-tabs.web.tsx, add \"type PressableProps\" to the import from \"react-native\".",
            "In the same file, change <Pressable {...props} to <Pressable {...(props as PressableProps)}.",
        ],
    },
    Note {
        choices: &["nextjs"],
        title: "Building needs the internet",
        text: "The template uses fonts from Google, which Next.js downloads when it builds the app.",
        fix: &[],
    },
    // M32. Only information: installing the workload wasn't tried, because it changes the
    // computer, and it was already there.
    Note {
        choices: &["dotnet-maui"],
        title: "Needs the .NET MAUI workload",
        text: "Creating and building the app needs it. Visual Studio can install it, or the command \"dotnet workload install maui\". Building for iOS and macOS also needs a Mac with Xcode.",
        fix: &[],
    },
    Note {
        choices: &["electron-react"],
        title: "Installing downloads Electron",
        text: "The first npm install runs the template's postinstall script, which downloads Electron itself. A package of electron-builder also has an install script, which picks its copy of 7-Zip. Without them, the app can't start, but it can still be built. That's why Electron can only use npm for now.",
        fix: &[],
    },
    Note {
        choices: &["yarn"],
        title: "Only Yarn 1.22 was tested",
        text: "The project asks for Yarn 1.22.22. Newer versions work differently, and weren't tested.",
        fix: &[],
    },
];

/// The notes for these choices, in the order of the list.
pub fn for_choices(selected: &[String]) -> Vec<&'static Note> {
    let is_chosen = |id: &str| selected.iter().any(|chosen| chosen == id);
    NOTES
        .iter()
        .filter(|note| note.choices.iter().all(|id| is_chosen(id)))
        .collect()
}

#[cfg(test)]
#[path = "notes_tests.rs"]
mod tests;
