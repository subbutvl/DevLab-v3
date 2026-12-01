# ADR-0010: Where kits may write, and how they are applied

- **Status:** Accepted
- **Date:** 2026-12-01

## Context
A kit writes files from the library into projects ([ADR-0005](0005-ai-library-git-repo.md)). The library can be shared ([ADR-0009](0009-library-folder.md)), so a kit can come from someone else. The project can be downloaded too, and its name and description replace placeholders. So neither the kit, its files nor these values can be trusted. Many small settings files make other tools run programs, such as `package.json` or `.vscode/tasks.json`. People can miss one in a long list.

## Decision
1. **Rust decides where a kit may write** (`apply.rs`). TypeScript has the same rules, only to show problems earlier. Both are tested with many of the same paths.

   | Files | Where |
   |---|---|
   | `.md`, `.markdown`, `.mdc`, `.cursorrules`, `.windsurfrules` | Anywhere in the project |
   | `.json`, `.yaml`, `.yml`, `.toml`, `.txt` | Only in `docs/specs/` |
   | MCP settings | Only `.mcp.json`, `.cursor/mcp.json` and `.vscode/mcp.json` |

   This is a list of what is allowed, because a list of dangerous files would never be complete. `.git` and `.devlab` are never allowed. Each part of a path has to work on Windows and macOS, links are never followed, and placeholders aren't allowed in paths.
2. **MCP settings start programs.** They are hidden until the user asks to see them. New or different ones need a choice, which is only possible after that, and the confirmation says what they can do.
3. **Placeholders are replaced once, as plain text,** so a value is never rendered itself. Values are kept on one line, without invisible characters, and limited to 500 characters. **In settings files, nothing is replaced:** a value with quotes could change other settings, such as the command of an MCP server. Placeholders that stay in a file are listed.
4. **Nothing is overwritten without a choice and a confirmation.** Every conflict needs one: skip, overwrite, or merge by hand, which starts with the project's own text. The confirmation lists every file by what happens to it.
5. **Everything is checked three times:**
   - Right before writing, DevLab reads the library, the project and its manifest again. If anything isn't as it was shown, nothing is written.
   - Rust then checks every file before it writes the first one. If one fails, nothing is written.
   - Right before writing each file, its path and version are checked again. New files never replace one that has appeared. If a file fails, the ones after it aren't tried, and DevLab says what was written.
6. **The manifest** (`.devlab/kit.json`) only lists files that are really there. It's written last. One that isn't valid is never changed, and files can't be tracked then. A copy over a tracked file removes its entry.
   - **The hash is of the library's text** with the project's values, not of what was written. After merging by hand, the file counts as changed in the project.
   - The commit is only stored if the library's file is exactly as committed. Otherwise it's `null`.
   - Hashes are SHA-256 of the text as UTF-8, with `\n` line endings and without a BOM. A small function in TypeScript calculates them, because `crypto.subtle` needs a secure context, which the app's own address may not be on every system.
   - **`kit` is the slug of a kit, or the id of a single item** (M24), such as `design-system/acme`, if it was applied to a new project without a kit. Only ids have a `/`. Both have at most 100 characters. Longer ones can't be applied to a new project, because the manifest wouldn't be valid.
7. **DevLab never commits in the project.** Kits are checked for secrets when they are saved, like everything else in the library.

8. **Comparing with the library (M20)** follows the same rules:
   - A project's manifest can come from anyone, so every path in it has to be one that a kit may write. Otherwise, nothing is read. Rust checks the library's paths, as always.
   - Files are only compared if the library has the same name as in the manifest. If both have a remote, it has to be the same too. This prevents mistakes, but it doesn't prove that it's the same library.
   - Tracked MCP settings are read to compare their hashes, but only shown after "Show". Only the states are kept, not the texts.
   - **An update is applied like a kit,** with every check and confirmation above. Each file keeps its own kit.
   - "Stop tracking" only changes the manifest, after a confirmation.

## Consequences
- Kits can't set up tools, for example with `.claude/settings.json` or `package.json`. Phase 4 is for that.
- **Markdown can be dangerous too:** agents follow rules, and commands or skills can contain shell commands. DevLab can't decide that, so the preview shows the whole text.
- In the header of a Markdown file, a value can change the line it's on, but can't add lines.
- Several files can't be written in one step. If one fails, the ones before it stay. The list of written files and git help to undo that. DevLab keeps no copies of overwritten files.
- Another program could still change a file between the last check and the write.
- The manifest contains the library's name and remote address, without a password. People may commit it, also to a public repository, so the confirmation says so.
- If a project's name, description or stack changes, its files can show an update (M20).
