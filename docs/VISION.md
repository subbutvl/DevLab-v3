# DevLab — Vision

## The problem
Developers who build a lot end up with dozens or hundreds of projects spread across folders, stacks and years. Today:

- **Finding and opening** a project means digging through the file explorer or remembering paths.
- **Knowing the state** of a project (last touched, uncommitted work, whether it was ever pushed, whether it still builds) means opening it.
- **Disk space** disappears into `node_modules`, `bin/obj` and Rust `target/` folders of projects nobody has touched in a year.
- **AI context** (CLAUDE.md, AGENTS.md, Cursor rules, spec templates, design-system docs) gets copied between projects by hand. The copies drift apart, and the best version is lost somewhere.
- **Starting a project** properly (scaffold, AI rules, design system, spec, git repo) is a manual checklist every time.
- **Deciding what to archive** is guesswork, so nothing gets archived.

Existing tools solve single pieces: editor project switchers, `npkill`, scaffolding CLIs, git GUIs. Nothing ties together the **whole lifecycle of local projects across stacks**.

## The product
**DevLab is a desktop control center for your local projects.** You can see all of them, keep them healthy, and start new ones with your AI context and design system already in place.

## Who it is for
1. **Primary:** individual developers with many local projects across more than one stack. This includes the author, who is the first user.
2. **Secondary:** small teams who want a shared library of AI rules, specs and design systems.

## Pillars
1. **Projects:** find projects across stacks, view them in one dashboard, launch them fast, browse files and edit markdown.
2. **Git:** status, commit, pull/push, branches, basic history, and PR tracking.
3. **AI context library:** collect AI rules, specs and design systems from existing projects, curate them centrally, apply them as kits, and detect when copies drift.
4. **Kick-starter:** create a new project from a stack template, an AI kit, a design system and a spec, then push it to GitHub in one flow.
5. **Health and triage:** activity, disk usage, dependency health, "at risk" alerts and archive suggestions.

## What DevLab is not
- **Not a file explorer.** It has a file tree for basic operations; bulk work goes to Explorer or Finder.
- **Not an IDE.** It edits markdown and small configs; source code opens in your editor.
- **Not a full git client.** It covers the everyday operations; conflicts, rebases and cherry-picks go to your editor or terminal.
- **Not a git host.** It shows PRs; reviews happen in the browser.
- **Never destructive without consent.** Every delete, clean or archive previews what will happen, asks for confirmation, and uses the OS trash where possible.

## Principles
- **Light actions inside, heavy actions handed off.** When something gets complex, hand off. Don't reinvent it.
- **Fast to reach.** One hotkey to a fuzzy launcher. Opening a project should take seconds.
- **Truthful state.** Activity comes from git and real file times, not guesses.
- **Stack-agnostic core.** Every stack is a plug-in provider; the core knows nothing about npm or dotnet.
- **Local-first and private.** Everything stays on the machine. Network calls happen only for GitHub and the user's own library remote.
- **Safe by design.** The UI cannot touch paths outside folders the user explicitly added.

## Success looks like
- The author uses DevLab every day instead of the file explorer to open projects.
- Every new project starts from a kit, so no AI rules or design docs are copied by hand.
- At least 10 GB of build folders reclaimed on the author's machine within the first month of Phase 6.
- No accidental data loss, ever.
