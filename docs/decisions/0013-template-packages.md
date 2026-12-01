# ADR-0013: Creating projects from template packages

- **Status:** Accepted
- **Date:** 2026-12-01

## Context
Expo projects are normally created with `create-expo`. [ADR-0012](0012-stack-builder.md) §6 says that a tool only gets a template from DevLab's lockfile, and isn't offered if that isn't possible. The code of `create-expo` 5.1.10 was read for this, but never run:

- **It always starts npm itself,** also for a local template (`file:`) or one in its cache: first `npm pack --dry-run`, then `npm pack`. On Windows it starts `npm.cmd` through `cmd.exe`. No option turns this off. [ADR-0011](0011-running-scaffolding-tools.md) doesn't allow that, and DevLab's PATH for tools doesn't have npm.
- **It sends telemetry** unless `EXPO_NO_TELEMETRY` is set, with a device id, and an account id if there is one.
- **It tries to create a git repository.** There's no option against that.
- **What it does with a template is small:** it copies the files, gives a few of them their final names, and changes `app.json` and `package.json`.

## Decision
1. **DevLab doesn't run `create-expo`.** npm only downloads Expo's official template package. DevLab copies its files and makes the changes itself. No code from the package runs while the project is created.
2. **The package has an exact version and a checksum in a lockfile,** and is installed the same way as tools (ADR-0011 §3 and §5): `npm ci`, with install scripts off, in DevLab's own folder.
3. **The lockfile only has the template.** The package lists what the new project needs, such as React Native, as its own dependencies. They are left out of DevLab's lockfile, so npm doesn't install them. This relies on npm using the lockfile's list. So after `npm ci`, **DevLab checks that nothing else is there:** only the package and npm's `.package-lock.json`, without links, and without a `node_modules` in the package. If not, the project isn't created.
4. **Everything is checked before it's copied:** links, special files, git repositories, and the limits for size and number of files (ADR-0011 §8). Files are copied to a new folder in the private folder, and never replace one. After that, all the steps for tools apply.
5. **The changes are exact edits** that include the template's version (ADR-0012 §5). So another version can't be used by mistake.
   - `gitignore` becomes `.gitignore`, and `_vscode` becomes `.vscode`. npm doesn't publish a `.gitignore`.
   - `app.json`: the name and the slug. For links to the app, the scheme is the name without dashes.
   - `package.json`: the name, version 1.0.0 and `private`. Its description, license and repository are about the template, so they're removed.
   - Expo's `LICENSE` file stays, as with `create-expo`. So DevLab doesn't offer to add a license.
6. **The same names are refused as by `create-expo`:** `expo`, `expo-router`, `react`, `react-dom`, `react-native` and `react-native-web`. Rust checks this, because only it knows specific stacks.
7. **The questions say what really happens.** The native one asks to download a template, not to run a tool. The preview and the confirmation say that no code from it runs. The native question also says that it can run when the user works on the project, so it isn't a guarantee.

## What was tested
On 2026-12-01 on Windows, with Node.js 26.7.0 and npm 11.19, and the templates 58.0.36 (Expo 58.1.0, React Native 0.88.1):

- **npm only installed the template.** Its files were the same as in the package with the checksum from npm's registry. With a wrong checksum, npm refused it.
- **Both were created with DevLab's own code.** Apart from these changes, their files are the same as in the packages, with DevLab's basic files. Copies of both were installed with install scripts off, and bundled for Android and iOS. The default one was also bundled for the web. No app was built or started, on a device or in an emulator.
- **The blank template passes the type check.** **The default one doesn't.** It had three errors. Two go away when there's an `expo-env.d.ts`, a file that Expo normally creates. The third is in the template's own `app-tabs.web.tsx`, which DevLab doesn't change. It has a build, so it counts as tested (ADR-0012 §4), but this is a limit.

## Consequences
- The changes come from reading `create-expo`. They weren't compared with a project that it created.
- **A new version of a template means checking again** what `create-expo` does, with new edits, a new lockfile, a new list of files, and new builds.
- **Other versions of npm weren't tested.** If one of them installs more, the check in §3 refuses it. If one refuses the lockfile, the project can't be created either.
- The templates were four days old when they were added. A checksum shows that a package wasn't changed, but not that it's safe.
- The options of `create-expo` aren't available, such as examples, other templates, and files for AI tools.
- Building for iOS needs a Mac, or a service that DevLab doesn't offer.
- This is only for packages that are copied as files. A template that needs its own code to run isn't covered by this decision.
