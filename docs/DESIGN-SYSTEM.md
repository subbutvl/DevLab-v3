# DevLab — Design System

DevLab should look and feel like a **professional developer tool**: dense, calm, fast and keyboard-first. It carries over the look of the V2 prototype (neutral shadcn palette, Geist, compact controls) and formalizes it.

## 1. Principles
1. **Information density over decoration.** Small type and tight rows; whitespace separates groups, not every item.
2. **Neutral chrome, meaningful color.** The interface is grayscale. Color only signals status, stack identity, workspace identity or danger.
3. **Monospace for machine things.** Paths, package names, branches, hashes, versions, commands and file names use Geist Mono. Human text uses Geist.
4. **Keyboard first.** Every action can be reached by keyboard; focus is always visible.
5. **Calm feedback.** Inline spinners on the element doing the work; toasts only for results; no blocking overlays except for destructive confirmations.
6. **Native feel.** Follow the OS theme by default and use the native title bar; context menus on right-click.

## 2. Foundations

### Typography
| Token | Size / line height | Weight | Use |
|---|---|---|---|
| `text-display` | 18 / 24 | 600 | Page titles |
| `text-title` | 14 / 20 | 600 | Section and dialog titles |
| `text-body` | 13 / 18 | 400 | Default UI text, table cells |
| `text-small` | 12 / 16 | 400 | Secondary text, form labels |
| `text-caption` | 11 / 14 | 400–500 | Metadata, hints, table headers (uppercase, tracking 0.05em) |
| `text-micro` | 10 / 12 | 600 | Badges (`NEW`, `MISSING`), counts |

- The type scale is also listed in `src/lib/utils/cn.ts`. Add new sizes there too: otherwise `cn()` takes them for text colors and drops the real color.
- Fonts: **Geist Variable** (sans), **Geist Mono Variable** (mono), bundled locally (no network fonts).
- Numbers in tables use `tabular-nums`.

### Color tokens
Neutral OKLCH palette (shadcn "neutral"). Defined as CSS variables on `:root` (light) and `.dark`.

| Token | Light | Dark |
|---|---|---|
| `--background` | `oklch(1 0 0)` | `oklch(0.145 0 0)` |
| `--foreground` | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` |
| `--card` / `--popover` | `oklch(1 0 0)` | `oklch(0.205 0 0)` |
| `--primary` | `oklch(0.205 0 0)` | `oklch(0.922 0 0)` |
| `--primary-foreground` | `oklch(0.985 0 0)` | `oklch(0.205 0 0)` |
| `--muted` / `--secondary` / `--accent` | `oklch(0.97 0 0)` | `oklch(0.269 0 0)` |
| `--muted-foreground` | `oklch(0.53 0 0)` | `oklch(0.708 0 0)` |
| `--border` | `oklch(0.922 0 0)` | `oklch(1 0 0 / 10%)` |
| `--input` | `oklch(0.922 0 0)` | `oklch(1 0 0 / 15%)` |
| `--ring` | `oklch(0.708 0 0)` | `oklch(0.556 0 0)` |
| `--destructive` | `oklch(0.52 0.22 27.3)` | `oklch(0.704 0.191 22.2)` |
| `--sidebar` | `oklch(0.985 0 0)` | `oklch(0.205 0 0)` |

**Semantic colors** (Tailwind palette; text uses -700 in light, because -600 is below AA on tinted badges, and -400 in dark; amber badges need -800; dots use -500):

| Meaning | Color | Used for |
|---|---|---|
| Active / success / in sync | emerald | status `active`, git clean, kit `in-sync`, a build or test that passed |
| Recent / info / new | sky | status `recent`, `NEW` badge, kit `update-available` |
| Dormant / warning | amber | status `dormant`, `MISSING`, uncommitted changes, kit `local-changes`, a runtime whose support ends within 180 days, a failed dependency check, a `Major` update, a build or test that took too long or couldn't run |
| Stale | orange | status `stale` |
| Danger / at risk | rose | destructive actions, "no remote", unpushed work, kit `diverged`, a runtime whose support ended, high or critical vulnerabilities, a build or test that failed |
| Archived / neutral | muted-foreground | status `archived`, "not a repo" |

**Workspace colors** (8 swatches, the -500 shade for dots): slate, blue, violet, pink, red, amber, green, teal.

Never use color alone: every colored dot comes with a label or tooltip.

### Spacing, radius, elevation
- 4 px base scale (Tailwind default). Common steps: 4, 6, 8, 12, 16, 24.
- Page padding 16 px; section gap 12 px; gap inside a control 6 px.
- Radius: `--radius: 0.625rem`. Controls use `rounded-md`, cards and dialogs `rounded-lg`, badges `rounded` (4 px).
- Elevation: flat by default, separated by 1 px borders. Shadows only on popovers, menus, dialogs and toasts (`shadow-md`/`shadow-lg`).

### Iconography
- **lucide-react**, 14 px in dense controls, 16 px in buttons and navigation; stroke 1.75–2.
- **Stack icons:** SVG files in `public/stack-icons/` (a light and a dark version each), 16 px, shown with `<img>` by `StackIcons`. They are copied from `tech-stack-icons` (MIT) because that package is one 9 MB file that can't be tree-shaken. Each stack provider chooses its icon (`iconFor`). A generic folder icon for "Other".

### Motion
- 120–150 ms ease-out for hover and press, 200 ms for drawers, dialogs and accordions.
- Honor `prefers-reduced-motion`: no transforms, only opacity changes.

## 3. Layout
```
┌─────────────┬────────────────────────────────────────────────┐
│ Sidebar     │ Page header (title · meta · primary actions)   │
│ 220px       ├────────────────────────────────────────────────┤
│ (48 when    │ Toolbar (search · filters · view options)      │
│ collapsed)  ├────────────────────────────────────────────────┤
│             │ Content (table / tabs / panels), scrolls       │
│ nav         │                                                │
│ workspaces  │                                                │
│ status      │                                                │
└─────────────┴────────────────────────────────────────────────┘
```
- The content area has a minimum width of 720 px; the sidebar collapses automatically below a 1100 px window width.
- Detail pages: two columns (320 px left meta column, flexible right side).
- Dialogs: `sm` 420 px (confirmations), `md` 560 px (forms), `lg` 760 px (review tables, diffs).

## 4. Components
Base: **shadcn/ui** (Radix) in `src/components/ui`. App-level components in `src/components/common`.

### Controls — sizes
| Size | Height | Text | Use |
|---|---|---|---|
| `xs` | 24 px | 12 | Inline in rows and toolbars inside panels |
| `sm` | 28 px | 12–13 | **Default** for toolbars, forms and dialogs |
| `md` | 32 px | 13 | Onboarding and empty-state calls to action |
| `icon-xs/sm` | 24/28 px | — | Icon-only actions (always with a tooltip and `aria-label`) |

### Buttons
- `default` (primary): one per view, the main action (Rescan, Import, Commit, Apply kit).
- `outline`: secondary actions. `ghost`: toolbar and row actions. `destructive`: confirmed destructive actions only.
- A loading button keeps its width, swaps its icon for a spinner and is disabled.

### Table (project list and similar lists)
- Header: 32 px, `text-caption` uppercase, muted, sticky, slightly translucent background.
- Rows: 36 px, `text-body`; hover `bg-muted/60`; selected `bg-muted`; focus ring 1 px.
- Row actions are always visible (not only on hover) for discoverability, as ghost icon buttons. They are pinned to the right edge, with a solid background, so they stay in view when the table scrolls sideways.
- Clicking an inner action never triggers the row click.
- Rows are memoized, because their menus and tooltips are slow to render. Everything passed to a row has to stay the same while the table scrolls.

### Badges and indicators
- **StatusBadge:** dot + label (`Active`, `Recent`, `Dormant`, `Stale`; `Archived` comes with archiving).
- **Flag badges:** `NEW`, `MISSING`, `ARCHIVED` (neutral, shown instead of `MISSING`), `MONOREPO`, and on the Health page `OLD` and `INCOMPLETE`: `text-micro` uppercase on a 15%-tinted background (`components/common/FlagBadge`). One with a reason shows it on hover and has it for screen readers, after the label.
- **GitIndicator:** branch (mono) + dirty dot (amber) + ↑n/↓n + rose icon for "no remote". The tooltip and accessible name say the same in words. An amber "Error" means git failed, and "—" means it isn't a repository (or hasn't been checked yet).
- **Tag chips:** outline badge, mono 10–11 px.
- **Drift state:** text in the semantic colors above. "Missing here" is amber, and "Can't be compared" is muted. The text always says the state, so it doesn't depend on the color.

### Feedback
- **Toasts** (sonner, bottom-right): success (short, auto-dismiss 3 s), error (stays until dismissed; has a "Copy details" action, and a second one if something can fix the problem, such as "Open settings").
- **Inline errors:** a destructive-tinted box inside the panel that failed, with a retry button.
- **Empty states:** icon in a 36 px muted square, a title (`text-title`), one line of hint text, at most one call to action.
- **Skeletons** for the first load of tables and panels; spinners for actions.

### Confirmations (destructive)
- Title names the action and the target ("Remove 3 projects from DevLab?").
- Body states exactly what happens and what does not ("Folders on disk are not touched.").
- For bulk or file-changing actions, list the affected items (scrollable).
- If the body is too long for the window, it scrolls. The title and buttons always fit, also at 960×600, and lists keep their height.
- The confirm button repeats the verb ("Remove", "Move to Trash"). Escape and Cancel are always available.

### Markdown rendering
- Compact prose: h1 16 px, h2 14 px, h3 13 px; body 13 px; code 12 px mono; tables 12 px.
- Code blocks use GitHub's light and dark colors, matching the app theme (`src/markdown.css`).
- Raw HTML is dropped, and links open in the system browser. Images are never loaded: each becomes a link to the web or to its preview in the Files tab. An image inside a link, such as a badge, shows as its text. There's no "Load images" button until that can be done safely (ADR-0007 §5).

### Git changes and diffs
- The bar at the top shows the branch, how it compares with the remote one, and Fetch, Pull, Push and Refresh. While one runs, its progress and Cancel take their place. Disabled buttons say why in their tooltip.
- Below it are problems that need an editor or terminal, and the last failure, both with hand-off buttons.
- The branch dialog works like the command palette: the focus stays in the field. A check marks the current branch, and a cloud marks remote ones.
- Confirmations for the first push and for switching use the default button, because nothing is lost.
- The list is 320 px wide, with 28 px rows and a heading for each group. It's a grid with one row in the tab order.
- Each file has git's letter (A, M, D, R, C, T, or ! for a conflict) in a semantic color, with its name as the tooltip and accessible name. Deleted files are also struck through. Then come its name and its folder (muted), both in mono.
- Plus stages and minus unstages, for a file or for its whole group.
- Diffs are unified, with 18 px rows in mono and two columns of line numbers. Added lines have an emerald background and `+`, deleted lines a rose one and `-`, so color is never the only sign. Long lines scroll sideways.
- The commit form is below the list, and takes up at most two thirds of the height. It says who commits, or why committing isn't possible. Errors are shown above the message, with the output and hand-off buttons, and can be closed.

### Git history
- The list takes up half of the width, with 28 px rows: graph, label, subject, author, date, short hash and a copy button. The author is hidden when the list is narrower than 512 px. It's a grid with one row in the tab order.
- Graph columns are 12 px wide, with 1.5 px lines and 7 px dots. They use the workspace colors, only to tell lines apart. The graph is hidden from screen readers: the details name a commit's parents.
- Branch, remote branch (cloud) and tag labels are outlined, in mono, with an icon that has an accessible name.
- The details show the message, then the files, then the diff of one file. Each part scrolls on its own.

### Recording a shortcut
- A button shows the shortcut, with "Turn off" next to it. While recording, it says "Press the keys…". Hints and problems are below it, in a status region.
- It focuses itself when clicked, because WebKit on macOS doesn't do that.

### New project
- **Two columns** that scroll on their own. The right one is 300 px wide, with the name, the choices and the location. "Continue…", the primary button, is always at its bottom. While it can't be used, it's at 50% opacity but can still have the focus. Names, folders and paths are in mono.
- **Cards** are in a grid, at least 210 px wide: a 16 px icon if there is one, the name, and a description in a caption. Only the name is the button (`aria-pressed`), so its accessible name is its visible text. Its `after` covers the card, so all of it can be clicked. The description and the reasons describe the button. A chosen card has a `foreground` border, a `muted` background and a check mark, which always takes up its space. A blocked card has a dashed border and `muted-foreground` text, with its reasons below in `foreground`. It can have the focus but can't be chosen (`aria-disabled`). Groups have a small heading.
- **Your choices** are a list with a remove button for each one, and its problems below it in `destructive`. A screen reader hears all problems when they change.
- **The preview** has the commands in mono on `muted`, and the files as a tree with one rem for each level. On the right is what DevLab adds or changes. The confirmation lists the new files for the choices, and those that are changed. A screen reader gets whole paths instead of the indentation.
- **Presets** are small outline buttons under "Start with a preset", pressed while exactly their choices are chosen. The user's own are in a group "Your presets", each with a ghost icon button to delete it, which asks first. One that can't be used is disabled, with its reason below in a caption. "Save as preset…" is an outline button below "Your choices", disabled until the choices can be created (M33).
- **"No …" cards** come first in their category and look the same. They're pressed if nothing else in the category is chosen, and clicking one removes its choices. They aren't listed in "Your choices". A category with no other choices is hidden.
- **Notes** ("Good to know") are a list of boxes with a border, a light `muted` background and an `Info` icon. Each has its title, its text and, if there is one, its fix as numbered steps. They never block anything, and color isn't used. They're below "Your choices", in the preview and in the confirmation.
- **Below the cards** are the basic files (check boxes in mono, and the license with its name next to it), "From your library (optional)" with three lists in a row, and "Afterwards" with check boxes for git and the editor. Problems are shown in `destructive` below their section. If something is downloaded, the confirmation's button is "Create…", because a native question follows. For a template that is only copied, the preview, the confirmation and the native question never say that a tool runs.
- While a project is created, a line says what happens, with Cancel next to it. The output below it is a log in mono, at most 320 px high, which scrolls on its own. A problem is shown in a `destructive` box above the output, with what is left and what can be done.
- **The first commit** is a form of up to 672 px: a heading, its files in a list that scrolls, the message, and the author below it in `muted-foreground`. "Commit…" is the primary button, with "Open the project without a commit" next to it. Results are shown above the buttons, with the output of hooks in mono. Messages that cover part of the window are only shown when the project opens, so they never cover the buttons of a step.

### Tools for new projects
- Each row has the tool's name and version (mono), what it's for, and its path (mono, cut off, with the full path as its tooltip). On the right are an icon and "Found" (emerald), "Not found" (muted) or "Can't be used" (amber, with the reason). It never says "Not installed".

### Library
- The list takes up 40% of the width (at least 320 px), with 40 px rows: the type's icon, the name (mono), the project and folder below it, and the date and size on the right. It's a grid with one row in the tab order.
- Each type has an icon with its name as the tooltip and accessible name (`features/library/itemTypes.ts`).
- What is missing from the list is said in an amber notice above it.
- **Compare:** the list takes up a third of the width (at least 288 px). Each group has a heading with its type, name and numbers of files and versions. Its files are indented, with the comparison on the right.
- **Side by side:** two equal columns in mono with 18 px lines, line numbers, and a rose `-` on the left or an emerald `+` on the right. Where one side has no line, its background is muted. A pin keeps a file on the left.
- **My library:** the list looks like the list of files, with the name and description, or an amber "Not valid". Above it are the library's name and path (mono), with buttons to show its folder or use another library. The item's pane has the name, type, tags and description, then Content or History and a menu for the file.
- **Item dialog:** up to 760 px wide, with the fields in two columns above the editor. In a small window, the editor gets smaller first, so that the buttons can always be seen.
- **Secret check:** with findings, a `destructive` box between the editor and the buttons, with a checkbox to confirm them. A long list scrolls inside it. Without findings, one muted line. It never says that a text is safe.
- **Sync:** a bar with the remote (mono, cut off, with the full address as its tooltip) and its button, then the same layout as the Git tab.
- **Commit check:** a confirmation with up to two lists: possible secrets, and files that weren't fully checked. Both wrap. It's destructive only if there are possible secrets.
- **Kits:** the list looks like the list of items. The kit's pane lists its files as `item/file → path` in mono, with problems in amber below them. "Apply to a project…" is its primary button. The dialog has the kit's files with their paths, and below them a search with the files to add.
- **Applying a kit** replaces the view, with "Back to kits" at the top. Files take up 40% of the width (at least 288 px), with 32 px rows: the path (mono), and what will happen on the right, in amber if it can't be applied or needs a choice. The chosen file shows its choices, then its text or both texts side by side. Merging adds an editor below them. The bottom bar has Track or Copy, what is missing, and "Apply…". Problems are shown above it and stay until everything is checked again.
- **AI Context tab:** a bar with the number of tracked files and their kits, "Update all from library (n)…" and Refresh. Below it, files take up 40% of the width (at least 288 px) under "From the library" and "Other AI files". Each has its path (mono), and its state or type on the right. A tracked file's pane has its actions, what its state means, where it comes from, and both versions. Updating replaces the tab's content with the view for applying kits, without Track and Copy.
- Files that can contain keys show a key icon and a "Show" button instead of their contents, each time they are chosen.

### File tree and code
- Tree rows are 26 px high, with 12 px per level. Folders have an arrow, links have their own icon, and names are in mono. Ignored files are dimmed and in italics.
- It follows the ARIA tree pattern: one row is in the tab order, arrow keys move, and typing finds a name.
- Code uses CodeMirror with the theme in `features/files/codeTheme.ts`, which only uses tokens. Its colors match the code blocks in markdown.

### Editor
- CodeMirror 6 with the app's mono font at 12–13 px, line numbers, and a theme taken from the tokens.
- Split view: editor | preview, with a resizable divider; preview can be toggled off.
- The tab and the file name show an amber unsaved dot (`UnsavedDot`); Ctrl/Cmd+S saves; closing with unsaved changes asks first.

## 5. Interaction patterns
- **Keyboard:**
  - Ctrl/Cmd+K: palette · Ctrl/Cmd+R: rescan · Ctrl/Cmd+, : settings · `/`: focus search · Escape: close or clear.
  - Arrow keys move through table rows · Enter opens · Space selects.
- **Context menus:** right-click on rows, workspaces and files offers the same actions as the ⋯ menu.
- **Long names** never make a dialog wider. They are cut off, or wrap if every part matters, such as the address of a push.
- **Hand-off:** when an action needs a real tool, show an inline panel: "This needs {editor/terminal/browser}", with a primary "Open in …" button.
- **Optimistic updates** for favorites, pins, tags, notes and moving workspaces; roll back with a toast if saving fails.
- **Copy:** any path, hash or branch can be copied with a click on its copy icon; show a "Copied" check for 1.5 s.

## 6. Accessibility
- WCAG AA contrast for text and essential icons in both themes (check muted-foreground on muted backgrounds).
- All icon-only buttons have an `aria-label` and a tooltip.
- Focus order follows the visual order; dialogs trap focus and return it to where it was. Radix can't do that for dialogs opened by code, menus or shortcuts, so `returnFocus` does it in the shared dialog components. Returning the focus doesn't open tooltips, which could cover other controls.
- Lists and tables use proper roles (`grid`/`row` for the interactive table, or native `table` with row buttons).

## 7. Writing style
- Sentence case everywhere ("Open in editor", not "Open In Editor").
- Verbs on buttons; nouns in titles.
- Say exactly what happens: "Move 2 folders to Trash" rather than "Delete".
- Errors say what failed and what to do next: "Couldn't push: authentication failed. Open a terminal to sign in."
