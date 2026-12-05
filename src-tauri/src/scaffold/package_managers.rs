//! The package manager of a new project (SPEC-phase-5.md §5.3). DevLab never starts pnpm or
//! Yarn, and uses npm for its own downloads. It only makes exact edits, so that the project
//! uses the version that was tested. npm is the default, and needs no edits.

use super::edits::{edit, Edit, NewFile};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PackageManager {
    Pnpm,
    Yarn,
}

pub const ALL: [PackageManager; 2] = [PackageManager::Pnpm, PackageManager::Yarn];

/// Where commands with npm have to change, besides `package.json`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Project {
    /// React, Next.js and the blank Expo app. Nothing else uses npm.
    Plain,
    /// `tauri.conf.json` has the commands that Tauri runs.
    Tauri,
    /// Its README says how to start.
    ExpoDefault,
}

impl PackageManager {
    pub fn id(self) -> &'static str {
        match self {
            Self::Pnpm => "pnpm",
            Self::Yarn => "yarn",
        }
    }

    /// The base name of a pair of files in `public/stack-icons/`.
    pub fn icon(self) -> &'static str {
        match self {
            Self::Pnpm => "pnpm",
            Self::Yarn => "yarn",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Pnpm => "pnpm",
            Self::Yarn => "Yarn",
        }
    }

    pub fn description(self) -> &'static str {
        match self {
            Self::Pnpm => "Saves space by sharing packages between projects",
            Self::Yarn => "Yarn 1, which is also called Yarn Classic",
        }
    }

    /// After all the other edits.
    pub fn edits(self, project: Project) -> &'static [Edit] {
        match (self, project) {
            (Self::Pnpm, Project::Plain) => PNPM,
            (Self::Pnpm, Project::Tauri) => PNPM_TAURI,
            (Self::Pnpm, Project::ExpoDefault) => PNPM_EXPO,
            (Self::Yarn, Project::Plain) => YARN,
            (Self::Yarn, Project::Tauri) => YARN_TAURI,
            (Self::Yarn, Project::ExpoDefault) => YARN_EXPO,
        }
    }

    /// The version of an add-on's new file for this package manager.
    pub fn new_file(self, new: &'static NewFile) -> &'static NewFile {
        match self {
            Self::Pnpm
                if new.file == PNPM_PRETTIER_IGNORE.file && new.text.contains(TAURI_OUTPUT) =>
            {
                &PNPM_PRETTIER_IGNORE_TAURI
            }
            Self::Pnpm if new.file == PNPM_PRETTIER_IGNORE.file => &PNPM_PRETTIER_IGNORE,
            _ => new,
        }
    }
}

/// Otherwise, Prettier formats this lockfile. It doesn't know `yarn.lock`, so that one is
/// safe.
static PNPM_PRETTIER_IGNORE: NewFile = NewFile {
    file: ".prettierignore",
    text: "pnpm-lock.yaml\n",
};
/// Tauri's also leaves out its build output.
const TAURI_OUTPUT: &str = "src-tauri/target\n";
static PNPM_PRETTIER_IGNORE_TAURI: NewFile = NewFile {
    file: ".prettierignore",
    text: "pnpm-lock.yaml\nsrc-tauri/target\nsrc-tauri/gen\n",
};

const TAURI: &str = "src-tauri/tauri.conf.json";
const README: &str = "README.md";

/// Before a line that every one of these templates has exactly once, and that stays there.
macro_rules! version {
    ($version:literal) => {
        edit(
            "package.json",
            "  \"scripts\": {\n",
            concat!(
                "  \"packageManager\": \"",
                $version,
                "\",\n  \"scripts\": {\n"
            ),
        )
    };
}
macro_rules! tauri {
    ($key:literal, $script:literal, $manager:literal) => {
        edit(
            TAURI,
            concat!("\"", $key, "\": \"npm run ", $script, "\""),
            concat!("\"", $key, "\": \"", $manager, " run ", $script, "\""),
        )
    };
}

const PNPM: &[Edit] = &[version!("pnpm@11.25.0")];
const PNPM_TAURI: &[Edit] = &[
    version!("pnpm@11.25.0"),
    tauri!("beforeDevCommand", "dev", "pnpm"),
    tauri!("beforeBuildCommand", "build", "pnpm"),
];
const PNPM_EXPO: &[Edit] = &[
    version!("pnpm@11.25.0"),
    edit(README, "   npm install\n", "   pnpm install\n"),
    edit(README, "   npx expo start\n", "   pnpm expo start\n"),
    edit(
        README,
        "\nnpm run reset-project\n",
        "\npnpm run reset-project\n",
    ),
    edit(README, "`npx expo lint`", "`pnpm expo lint`"),
];

const YARN: &[Edit] = &[version!("yarn@1.22.22")];
const YARN_TAURI: &[Edit] = &[
    version!("yarn@1.22.22"),
    tauri!("beforeDevCommand", "dev", "yarn"),
    tauri!("beforeBuildCommand", "build", "yarn"),
];
const YARN_EXPO: &[Edit] = &[
    version!("yarn@1.22.22"),
    edit(README, "   npm install\n", "   yarn install\n"),
    edit(README, "   npx expo start\n", "   yarn expo start\n"),
    edit(
        README,
        "\nnpm run reset-project\n",
        "\nyarn run reset-project\n",
    ),
    edit(README, "`npx expo lint`", "`yarn expo lint`"),
];

#[cfg(test)]
#[path = "package_managers_tests.rs"]
mod tests;
