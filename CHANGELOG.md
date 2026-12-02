# Changelog

## 0.1.3

- The selected row is visible everywhere: Command Palette, quick pickers, context menus, Quick Fix, dropdowns, suggestions, side bar and panel lists. Row hover is visible too. All of them use one translucent `bg9` tint.
- The suggest widget, hovers and parameter hints have a thin `bg7` edge, so they separate from the code behind them.
- Focused inputs and buttons get a quiet grey outline. Context menus get a thin edge.
- Input validation messages are light text on dark grey with a colored border, instead of tan text on a colored fill.
- The current find match stands out from the other matches. Occurrence highlights and diff tints are a step stronger.
- Merge conflicts: the incoming side is green, clearly apart from the blue current side. Debugger: the focused stack frame is blue, apart from the yellow top frame.
- Git file colors, ghost text, CodeLens, line numbers and placeholders are easier to read. Renamed files use the staged color.
- Toolbar hover, secondary buttons, scrollbar hover and drag, the focused notebook cell and source control graph lanes are easier to tell apart.

## 0.1.2

- The integrated terminal uses the kitty color scheme: white text, kitty's 16 ANSI colors, a `#545652` selection with white text and a white cursor. Terminal chrome (command decorations, find matches, overview ruler) keeps the Atelier palette.

## 0.1.1

- The theme is listed as **Atelier Black** in the color theme picker. The first Marketplace upload still called it Atelier Dark. If your `workbench.colorTheme` setting says `Atelier Dark`, pick **Atelier Black** again.
- The Marketplace page no longer turns hex values like `#000000` into broken links to GitHub issues.
- The README links two new companion extensions: Atelier Panel Toggle and Atelier Auto Gutter.

## 0.1.0

First release, built from a personal patch of Gruvbox Material Dark (hard contrast, material palette, v6.5.2).

### Carried over unchanged

- All 452 hand-tuned workbench values, all 276 token rules and all semantic token colors.
- The surface model: a pure black base, the shifted `bg0`..`bg9` ramp, and the original hard-contrast `#070808` and `#131414` kept as `line` and `sunken`.

### Fixed

- `git.blame.editorDecorationForeground` inherited the black inlay-hint text, so inline blame was invisible on the black editor. It is now `grey0`.
- `commentsView.unresolvedIcon`, `notebook.cellInsertionIndicator` and `chat.voiceGlowBaseColor` default to `focusBorder`, which is transparent here, so they never showed. They now have values.
- `inlineEdit.gutterIndicator.primaryForeground` drew a black icon on a 40% grey wash. It now uses `fg`.
- `checkbox.disabled.*` mixed black with the orange checkmark into a brown. It is now neutral.
- `editorIndentGuide.background` and `.activeBackground` are deprecated. They moved to `background1` and `activeBackground1`.
- Removed keys VS Code no longer reads: `activityBar.dropBackground`, `imagePreview.border`, `welcomePage.buttonBackground`, `welcomePage.buttonHoverBackground`, `notebook.focusedRowBorder`.

### Filled

Atelier sets 137 colors the patch didn't, including the fixes above. Most of them previously fell back to stock VS Code values (`#007acc` blue, `#ffffff` white, `#3399cc` tab-modified blue and others) and now come from the palette. They cover diff and merge editors, chat, agent sessions, the modern layout (`surface.border`), the command center, the SCM graph, terminal command decorations, debug views, testing badges, radio controls, activity bar badges and the top/bottom activity bar. The audit reports zero gaps against VS Code commit `b4bd9bd3c0`.

Extension colors are now on the palette too: Error Lens (inline messages, line tints, status bar), GitHub Pull Requests (merged/draft/closed), Remote Repositories decorations and Rainbow CSV column tracking.
