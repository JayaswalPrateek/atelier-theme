# Atelier Black

A quiet, borderless dark theme for VS Code. One black surface, warm grey chrome, and color only where it means something.

## Install

Install **Atelier Black** from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=jayaswalprateek.atelier-theme). You can also run:

```sh
code --install-extension jayaswalprateek.atelier-theme
```

Then open **Preferences: Color Theme** and pick **Atelier Black**.

## Companion extensions

Four small extensions for a minimal layout. They live in [`extensions/`](https://github.com/JayaswalPrateek/atelier-theme/tree/main/extensions) and are published separately, so install only what you want:

- [**Atelier Panel Toggle**](https://marketplace.visualstudio.com/items?itemName=jayaswalprateek.atelier-panel-toggle): one status bar button that shows and hides the bottom panel.
- [**Atelier Auto Gutter**](https://marketplace.visualstudio.com/items?itemName=jayaswalprateek.atelier-auto-gutter): removes the empty column in front of each line and brings it back only while git change bars need it.
- [**Atelier File Label**](https://marketplace.visualstudio.com/items?itemName=jayaswalprateek.atelier-file-label): for layouts without tabs or a title bar. Shows the active file's name with the git colors and badges a tab has, lines added and removed since the last commit, and the workspace name in the status bar.
- [**Atelier Run**](https://marketplace.visualstudio.com/items?itemName=jayaswalprateek.atelier-run): two status bar buttons (⌃⌥R, ⌃⌥⇧R) that run the current C++, Python, JS/TS, Go or Java file in a full-screen kitty window and end with a measured execution report: time, cores, P/E-core split, IPC, energy, memory, and changes since the last run. macOS only; see [its README](https://github.com/JayaswalPrateek/atelier-theme/tree/main/extensions/run#readme) for the `runstat` and fish command setup.

Atelier started as a long-running personal patch of the (now archived) [Gruvbox Material](https://github.com/sainnhe/gruvbox-material-vscode) dark theme, hard contrast. The syntax colors are Gruvbox Material's. The workbench has been reworked around the rules below and audited against every color VS Code currently exposes.

## Design rules

These rules decide every value in `src/workbench.js`. New colors should follow them.

1. **One surface.** The editor, side bar, panel, tabs, title bar, status bar, activity bar and menus all sit on pure black `bg #000000`. Borders between chrome regions use that same black, so regions are separated by space, not lines (`tab.border`, `panel.border`, `statusBar.border`, `titleBar.border`, `activityBar.border`, `surface.border`).
2. **Hairlines only where identical surfaces meet.** Split editors and stacked panel sections get `line #070808`, which is barely off black. Nothing else gets a dividing line.
3. **Elevation by warmth, not outlines.** Floating UI (hover, suggest, peek, notifications, quick input, debug toolbar) lifts onto warm greys `bg0 #2a2827` to `bg2 #32302f`. Where a widget has a border, it matches the fill: notifications, inline chat, secondary buttons. The exception is pop-ups that sit on code (suggest, hover, parameter hints): they get a thin `bg7` edge.
4. **Monochrome chrome.** Chrome text uses the grey ramp: `grey2` for primary, `grey1` for secondary, `grey0` for inactive and for the status bar. Active states are thin grey underlines (`tab.activeBorder`, `activityBar.activeBorder`, `panelTitle.activeBorder`), never an accent color. Focus is a quiet grey outline (`focusBorder` is `bg8`), never an accent, and list rows have no ring. Buttons and badges are inverted: `grey2` fill with black text.
5. **Color is meaning.** Accents appear only for state and content. Red is error or deleted, yellow is warning or untracked, blue is info or modified, green is added or a link, aqua is passed or staged, purple is a conflict. Syntax keeps the Gruvbox Material palette.
6. **Status never repaints the bar.** Debugging, offline and no-folder states keep the black status bar and change only the text color.
7. **Controls are outlines.** Inputs and dropdowns have a transparent or black fill with a `bg5` outline. Settings-editor controls use `bg7`. Menus, black like the editor, get the same `bg5` outline. Validation messages are `bg0` with a colored border.
8. **One loud element.** Inlay hints are solid pills with black text: green for general hints, purple for types, `fg` for parameters.
9. **The terminal matches kitty.** What the shell draws in the integrated terminal (foreground, the 16 ANSI colors, selection, cursor) uses the `term*` colors, a copy of the kitty theme, so a shell looks the same in VS Code and in kitty. The terminal's chrome (command decorations, overview ruler, find matches, sticky scroll, borders) follows the rules above. Both sit on the same black.
10. **Rows share one tint.** Hover, selected and focused rows are translucent `bg9`, so the same value shows on black, frosted glass and warm grey: `50` for hover and menu selection, `60` for inactive selection and the keyboard cursor, `80` for the active selection, pickers and suggestions.

## Layout

```
src/palette.js     every hex value, named (bg, line, sunken, bg0..bg9, grey0..2, fg*, accents, term* for the terminal)
src/workbench.js   UI colors, grouped like the official theme-color reference
src/syntax.js      TextMate tokenColors
src/semantic.js    semanticTokenColors
src/build.js       writes themes/atelier-dark-color-theme.json (fails on unknown palette names or bad hex)
tools/audit.js     resolves every VS Code color against the built theme and writes reference/COLORS.md
tools/extract-registry.js, tools/sync-vscode.sh   refresh the VS Code color registry and docs
tools/vscode-repatch.js, tools/vscode-fullscreen-noborder.sh   personal VS Code patches, see ui/MY-CUSTOMIZATIONS.md section 7
reference/         upstream docs, VS Code's default themes, the registry snapshot, COLORS.md
atelier            the original patched Gruvbox Material JSON, kept for reference
extensions/        the companion extensions, each packaged and published on its own
ui/                personal custom CSS/JS layer (not packaged), see below
```

`ui/` is a git subtree of [Smooth UI](https://github.com/7hebel/vscode-ext-smooth-ui) by 7hebel, adapted to Atelier Black and loaded through the Custom CSS and JS Loader extension (`vscode_custom_css.imports` pointing at `ui/css.css` and `ui/js.js`). It is not part of any published extension. `ui/update.sh` merges new upstream commits into `ui/` only when they merge cleanly; `ui/MY-CUSTOMIZATIONS.md` lists every change.

`themes/atelier-dark-color-theme.json` is a build output. Edit `src/` and run `npm run build`.

## Develop

```sh
npm run build    # src/ -> themes/atelier-dark-color-theme.json
npm run watch    # rebuild on save
npm run audit    # report gaps, deprecated and unknown keys; regenerate reference/COLORS.md
npm run check    # build + audit
```

To preview changes, press F5 in this folder. That opens an Extension Development Host with Atelier installed; pick **Atelier Black** there. With `npm run watch` running, saved edits show up live.

There are no dependencies. Node 18 or newer is enough.

### What the audit checks

`tools/audit.js` evaluates each color's default the same way VS Code does: `transparent()`, `darken()`, `lessProminent()`, `oneOf()`, `ifDefinedThenElse()` and so on, all against Atelier's values. It reports what every color actually renders as. A **gap** is a color Atelier doesn't set whose default chain ends in a stock VS Code hex value, such as `#007acc` blue or `#ffffff` white. Gaps are what make a theme look patched, so the audit exits non-zero on any gap, on deprecated keys and on keys VS Code no longer knows.

`reference/COLORS.md` lists every themable color with its description, VS Code's dark default, Atelier's resolved value and whether it is set, inherited, transparent or not drawn.

### Keeping up with VS Code

VS Code adds colors most months. To pick them up:

```sh
npm run sync     # sparse-clones microsoft/vscode into .cache/, re-extracts the registry, refreshes docs
npm run check    # new gaps show up here; add them to src/workbench.js
```

Extracting the registry needs the TypeScript compiler. The script uses the copy that ships inside VS Code. Set `TYPESCRIPT=/path/to/typescript.js` if VS Code isn't installed in the default location.

## Publish

1. Bump `version` in `package.json` and add a `CHANGELOG.md` entry.
2. Run `npm run package`. This runs `check` first and produces `atelier-theme-<version>.vsix`.
3. Try it locally with `code --install-extension atelier-theme-<version>.vsix`.
4. Publish to the Marketplace with `npm run publish:vsce` (after `npx @vscode/vsce login jayaswalprateek`). This uploads the `.vsix` from step 2.
5. Publish to Open VSX with `npm run publish:ovsx -- -p <token>`.

The companion extensions in `extensions/panel-toggle`, `extensions/auto-gutter`, `extensions/file-label` and `extensions/run` have the same `package`, `publish:vsce` and `publish:ovsx` scripts. Run them from each folder. Packaging uses `--no-gitHubIssueLinking`, because otherwise `vsce` turns hex values such as `#000000` in the README into links to GitHub issues.

## License

MIT. Derived from Gruvbox Material for VS Code by sainnhe (MIT), which builds on gruvbox by morhetz.
