# My VS Code customizations

Everything changed on 2026-11-29 to tidy up the VS Code UI, where each piece
lives, and how likely it is to break. Written so it can be picked up later
without the original chat.

This folder (`ui/` in the atelier repo, formerly `~/.config/vscode-ui/`) started as a copy of the Smooth UI
project (see `README.md`). `css.css` and `js.js` are my edited versions, loaded
into VS Code by the **Custom CSS and JS Loader** extension
(`be5invis.vscode-custom-css`) through `vscode_custom_css.imports` in
`settings.json`.


## 1. Custom CSS (`ui/css.css`, near the end of the file)

| # | What it does | How |
|---|---|---|
| 1 | Bold label on the active bottom-panel tab (Terminal, Problems, Output, Debug Console) | `font-weight: 600` on `.part.panel .composite-bar .action-item.checked .action-label` |
| 2 | No little "v" pointer under tooltips (status bar, activity bar, etc.) | Hides `.workbench-hover-pointer` everywhere |
| 3 | Panel Toggle chevron points down while the panel is open (instant, no animation) | Rotates the icon when `.split-view-view.visible > #workbench\.parts\.panel` exists. Targets `.statusbar-item[id^="jayaswalprateek.atelier-panel-toggle."]` |
| 4 | Space between inlay hint pills and the code around them | `margin: 0.3em` on the outer edges of `.view-line span[class*="dyn-rule-"]` runs (skips `.colorpicker-color-decoration`) |
| 5 | Branch name in the status bar without the icon in front of it | Hides `.codicon` in `#status\.scm\.0` and sets its label to `white-space: nowrap` so the leftover space goes away |
| 6 | Status bar slot for the breadcrumbs (added 2026-11-30, see section 5) | Sizes `#atelier-statusbar-breadcrumbs` to its content (max 40vw, cuts from the left), hides the emptied `.breadcrumbs-below-tabs` rows, pins breadcrumb dropdowns just above the status bar, hides the slot while a modal editor is open |
| 7 | Italic / strike-through on the Atelier File Label name | Matches the name item's `aria-label` ending in `(preview)` / `deleted)`; pulls the badge item 4px closer |
| 8 | Panel Toggle chevron at the far left of the status bar (added 2026-11-30) | `order: -1` on `.left-items > .statusbar-item[id^="jayaswalprateek.atelier-panel-toggle."]`. A priority setting can't do it: VS Code pins the remote indicator (`status.host`) at priority `Infinity` |
| 9 | Status bar breadcrumbs in status bar colors (added 2026-11-30) | Remaps `--vscode-breadcrumb-foreground` / `-focusForeground` / `-activeSelectionForeground` on the slot to `statusBar.foreground` / `statusBarItem.hoverForeground`. Symbol icons keep their colors; the dropdown is unaffected |
| 10 | 4px gap between a crumb's icon and its name (added 2026-11-30) | VS Code's own rule is scoped to the editor title, so it's redone for `#atelier-statusbar-breadcrumbs`. The `>` after the last crumb is kept on purpose: it separates the breadcrumbs from the file name. `margin-right: -6px` on the slot (only while that `>` shows) evens the space on its two sides (measured 5.8px before vs 12.1px after). Not on the `>` itself: the slot's `overflow: hidden` would clip its tip |
| 11 | Empty breadcrumbs become one chevron (added 2026-11-30) | When there's no symbol to show, VS Code renders `<span>…</span>` plus a `>`. Both are hidden and a `chevron-up` is drawn in their place, flipping down while the outline dropdown is open (`.context-view:not([aria-hidden="true"]) > .monaco-breadcrumbs-picker`). Clicking it again closes the dropdown. The glyph is hard-coded from the **Material Product Icons** font (`pi-material-icons`, `\ea26`) so it matches the Panel Toggle; if `workbench.productIconTheme` changes, update the font and glyph (codicon's is `\eab7` in `codicon`) |
| 12 | Same chevron while a selection spans several lines (added 2026-11-30) | `js.js` adds `.atelier-collapsed` to the slot; every crumb after the first is hidden and the first shows only the chevron (its dropdown lists the top-level symbols) |
| 13 | Pop-ups over code separate from it (added 2026-12-02) | Suggest list, its details, parameter hints and editor hover share `--atelier-over-code-*` variables: an 80% tint (the 12px blur stays), one dark shadow, 18px text. Menus, Command Palette and tooltips keep `workbench.modernUIFrostedGlassOpacity`. A hovered suggest row is not lit, only the selected one. The overload switcher in parameter hints (arrows and `1/2`) is 12px in the secondary grey. The rename box (its key hint is 12px), the problem box (F8) and plain values in the debugger hover are 18px too. Keep the 18px equal to `editor.suggestFontSize` |
| 14 | Debugger inline values as small pills (added 2026-12-02) | 12px and rounded on `.debug-inline-value`, the size of the inlay hints |


## 1b. Custom JS (`ui/js.js`, added 2026-11-30)

- Second block: breadcrumbs in the status bar, see section 5.
- Third block: the editor selection item (`status.editor.selection`) shows
  only `Ln X, Col Y`. VS Code appends `(N selected)` with no setting to turn
  it off, so a MutationObserver on the status bar cuts any trailing `(...)`
  from the label and its `aria-label` (by shape, so any display language).
  With several cursors it reads `N selections`.
- Fourth block: sets `.atelier-collapsed` on the breadcrumbs slot (CSS item
  12) while the active editor's selection layer has `.selected-text` blocks on
  two or more rendered lines. Only on-screen lines count.


## 2. Settings (`~/Library/Application Support/Code/User/settings.json`)

| Setting | Value | Why |
|---|---|---|
| `vscode_custom_css.statusbar` | `false` | Hides the paint-bucket status icon the Custom CSS extension adds (it only shows that injection is active; clicking does nothing) |
| `editor.lineDecorationsWidth` | switched between `0` and `5` by Atelier Auto Gutter | The 10px column in front of each line (VS Code's default) is where git change bars are drawn |
| `scm.diffDecorationsGutterWidth` | `5` (already set before) | Width of the git bars. Auto Gutter uses this as the "shown" width |
| `activitusbar.views` | `outline` entry removed (2026-11-30) | The breadcrumb chevron (CSS item 11/12) opens the outline dropdown instead. A toggle-panel entry was tried here earlier, then replaced by the Panel Toggle extension so it could sit on the left |
| `editor.suggestFontSize` / `editor.suggestLineHeight` | `18` / `28` | Suggestions smaller than the 24px code (2026-12-02) |
| `errorLens.fontSize` | `12px` | Same size as inlay hints and code lenses (2026-12-02) |
| `git.blame.editorDecoration.enabled` | `false` | Blame looked like code at the end of the line; the status bar already shows it (2026-12-02) |
| `errorLens.enabledDiagnosticLevels` | `["info", "hint"]` | Intentional: Error Lens shows only info/hint inline; errors and warnings stay as squiggles and in Problems |


## 3. My extensions (published, publisher `jayaswalprateek`)

Source: `~/Code/atelier/extensions/` in https://github.com/JayaswalPrateek/atelier-theme
Release with all `.vsix` files: https://github.com/JayaswalPrateek/atelier-theme/releases/tag/v0.1.1

| Extension | ID | What it does |
|---|---|---|
| Atelier Panel Toggle 0.1.0 | `jayaswalprateek.atelier-panel-toggle` | `$(chevron-up)` status bar button that runs `workbench.action.togglePanel` (same as Cmd+J). Default: left side, priority `9999`, which puts it right after the source control branch (`10000`) and before the Error Lens icons (`-9000`). Settings: `atelierPanelToggle.icon`, `.alignment`, `.priority` |
| Atelier Auto Gutter 0.1.0 | `jayaswalprateek.atelier-auto-gutter` | Sets `editor.lineDecorationsWidth` to `scm.diffDecorationsGutterWidth` (5) while any visible editor shows a git-tracked file with changes (staged/unstaged) or unsaved edits, otherwise `0`. Untracked/ignored/non-repo files count as "no bars". Only the focused window writes the setting |
| Atelier File Label 0.1.1 | `jayaswalprateek.atelier-file-label` | Status bar items for the no-tabs / no-title-bar layout. Right side: active editor name (priority `100.5002`, just left of Ln/Col at `100.5`) with the tab's git colors and badges (`100.5001`), read-only lock and deleted state (no problem counts: the status bar already has them); `+added −removed` lines vs HEAD, unsaved edits included (`100.4999`/`100.4998`, just right of Ln/Col). Left side: workspace name (`10000.5`, just before the branch). 0.1.1: an undecorated name uses the status bar's own color instead of the brighter `tab.activeForeground` |
| Atelier Black 0.1.1 (theme) | `jayaswalprateek.atelier-theme` | Not changed visually in this session. 0.1.1 fixes the Marketplace name (was "Atelier Dark") and the README hex values that had become GitHub issue links, and links the two extensions |

The first local prototypes (`local.panel-toggle`, `local.auto-gutter`) were
uninstalled and deleted; the published versions above replace them.

Publishing: the Marketplace uploads were done by hand at
https://marketplace.visualstudio.com/manage (publisher ⋯ → Update for the
theme, + New extension → Visual Studio Code for new ones). Each extension
folder also has `npm run package` / `publish:vsce` / `publish:ovsx` scripts.
Packaging uses `--no-gitHubIssueLinking` so `#000000`-style text isn't turned
into issue links. Open VSX was never published (needs a token from open-vsx.org).


## 4. What can break with updates

**Every VS Code update replaces VS Code's own files**, which removes the
injected CSS/JS and the fullscreen-border patch (section 7). Since 2026-12-04
this is re-applied automatically, see section 7. By hand: Command Palette →
**Reload Custom CSS and JS**, run `tools/vscode-fullscreen-noborder.sh`, then
restart.

**CSS relying on VS Code's internal DOM (may break in any release):**

| Item | Risk | Depends on |
|---|---|---|
| 4 Inlay hint spacing | High | Generated `dyn-rule-*` class used for hint styling |
| 3 Chevron flip | Medium | Panel inside a `.split-view-view.visible` slot, and the `jayaswalprateek.atelier-panel-toggle.` status bar id prefix |
| 5 Branch icon | Medium | The branch item being `status.scm.0` |
| 1 Bold panel tab | Low-medium | Panel tab bar selector |
| 2 Tooltip pointer | Low-medium | `.workbench-hover-pointer` class |
| 6 + js.js breadcrumbs | High | Breadcrumbs class internals and status bar layout, see section 5 |
| 7 File Label styling | Low-medium | Status bar item ids and `aria-label` on the item element |
| 9-12 Breadcrumb colors, gaps, chevron | Medium-high | Breadcrumb widget DOM (`.monaco-breadcrumb-item`, bare `<span>` placeholder, `.codicon-breadcrumb-separator`, context view `aria-hidden`), the editor's `.view-overlays .selected-text` layer, and the Material Product Icons font name and glyph |
| js.js selection label | Low-medium | Status bar item id `status.editor.selection` and the count being a trailing `(...)` |
| 8 Panel Toggle far left | Low | `.left-items` being a flex row and the `jayaswalprateek.atelier-panel-toggle.` id prefix. If it breaks, the button goes back to after the branch |

When one breaks it just stops working; nothing crashes. To fix: open
Developer Tools (Help → Toggle Developer Tools), inspect the element, and
update the selector in `css.css`.

**Extensions (low risk, public API only):**
- Panel Toggle's position assumes source control at priority `10000` and
  Error Lens at `-9000`. If those change it moves, but still works. Adjust
  `atelierPanelToggle.priority`.
- Auto Gutter uses the built-in git extension API v1 and its status codes
  (7 = untracked, 8 = ignored). If they change it may stick at 0 or 5.
- After uninstalling Auto Gutter, `editor.lineDecorationsWidth` keeps its last
  value; delete it from `settings.json` to get the default back.

**Settings:** documented settings, survive updates.


## 5. No tab bar: file name and breadcrumbs in the status bar (2026-11-30)

Goal: `workbench.editor.showTabs: "none"` with nothing above the code, and on
the right of the status bar, in order: breadcrumbs, file name (with tab
colors/badges), Ln/Col.

- **Breadcrumbs** are VS Code's real widget, moved by `js.js`. With tabs set
  to `none`, VS Code still builds a breadcrumbs bar per editor group and
  reserves `BreadcrumbsControl.HEIGHT` (22px) above the code for it. The
  script runs before VS Code's own code, catches that class when its static
  block assigns `HEIGHT`, sets it to `0` (so the code gets the row), and wraps
  `update`/`show`/`hide` to keep the active group's bar in the
  `#atelier-statusbar-breadcrumbs` slot (inserted in the status bar's
  `.right-items` right after the File Label name item). Breadcrumb dropdowns
  only open downward, so while one opens (`_onSelectEvent`) the script reports
  the item as sitting higher, and CSS pins the dropdown's bottom above the
  status bar.
- **File name** is the Atelier File Label extension. Extensions can't read
  label decorations, so it rebuilds them from Git and the file's
  state on disk, merged with VS Code's rules (worked out from the 1.148
  source). Italic/strike-through need CSS item 7.
- Needs `breadcrumbs.enabled` (default on). `breadcrumbs.filePath: "off"`
  means the bar shows only symbols, so it is empty at the top of a file.
- Not covered: auxiliary (floating) windows get no breadcrumbs, the name
  can't show other extensions' decorations or a session-only read-only toggle,
  and the name has no tab right-click menu / double-click pin / middle-click
  close.

**Risk: high.** It depends on the breadcrumbs class having `isHidden`,
`_onSelectEvent`, `revealLast`, a static `HEIGHT = 22`, and the status bar's
`.right-items` being `row-reverse`. If a release changes those, the script
does nothing and the breadcrumbs row simply comes back above the code (no
crash). Fix by inspecting with Developer Tools and adjusting the checks in
`js.js`.


## 6. After a VS Code update, check

1. The custom CSS loaded (section 7 does this; if not, see its log).
2. Inlay hints have space around them.
3. The panel chevron flips when the panel opens.
4. The branch name has no icon.
5. No empty row above the code; breadcrumbs sit left of the file name in the
   status bar, and clicking one opens its dropdown above the status bar.
6. At the top of a file (no symbol) and with a multi-line selection the
   breadcrumbs show one chevron, which flips while its dropdown is open.
7. Selecting text leaves the Ln/Col item without `(N selected)`.


## 7. Fullscreen edge outline and automatic re-patching (2026-12-04)

**Edge outline.** In fullscreen (`window.nativeFullScreen: false`) macOS drew
a 1pt light outline around the screen edges. It belongs to the window shadow,
outside the web page, so CSS can't reach it. `tools/vscode-fullscreen-noborder.sh`
patches `out/mainImpl.js` so `setSimpleFullScreen` also calls
`setHasShadow(!fullscreen)`. Measured before/after on screenshots: the 2px
lighter edge pixels are gone. `--check` / `--undo` are available; `--undo`
only sticks while the LaunchAgent below is unloaded.

**Scroll shadow.** The strip along the top of a scrolled editor, list or
terminal is `scrollbar.shadow`, made transparent in `settings.json`
(`workbench.colorCustomizations`), not in the theme.

**Re-patching after updates.** LaunchAgent `local.vscode-repatch`
(`~/Library/LaunchAgents/local.vscode-repatch.plist`) runs
`tools/vscode-repatch.js` through VS Code's own binary in Node mode
(`ELECTRON_RUN_AS_NODE=1`), so macOS lets it write inside the app bundle. It:

1. inlines `vscode_custom_css.imports` into `workbench.html` exactly like the
   Custom CSS extension's Reload command (same markers and `.bak-custom-css`
   backup, so the extension's commands still work);
2. sets `workbench.html`'s checksum in `product.json`, so there is no
   "installation appears to be corrupt" warning;
3. applies the fullscreen-border patch;
4. if 1 or 3 had to be redone and VS Code started under 3 minutes ago (the
   update just relaunched it), quits and reopens VS Code; otherwise posts a
   notification.

It runs when `/Applications` changes (updater or brew swapping the bundle),
when `ui/css.css`, `ui/js.js` or `settings.json` change (so CSS edits only need
**Developer: Reload Window**), every 30 minutes, and at login. It logs only
when it changes something: `~/Library/Logs/vscode-repatch.log` (Electron's
harmless codesign line goes to `vscode-repatch.stderr.log`).
`vscode-repatch.js --dry-run` shows what it would do. Stop it with
`launchctl bootout gui/$(id -u)/local.vscode-repatch`.

**Risk: medium.** The border patch matches the minified
`setSimpleFullScreen(x){let y=this.win;` shape; if a release changes it, the
log says `pattern not found`, a notification says so once for that VS Code
version, and the outline comes back (nothing breaks).
The CSS step depends on the extension's marker format staying the same.
