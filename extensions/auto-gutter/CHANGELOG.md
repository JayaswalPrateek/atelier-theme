# Changelog

## 0.1.2

- `settings.json` no longer marks `editor.lineDecorationsWidth` as an "Unknown Configuration Setting". VS Code reads the setting but never declares it, so the extension now declares it.
- The extension now writes the setting through the VS Code settings API instead of editing `settings.json` itself, so it also follows the active profile.

## 0.1.1

- The column never hid. VS Code refuses to write `editor.lineDecorationsWidth` through the settings API because it is not a registered setting, so the extension now edits `settings.json` directly.
- In Restricted Mode the extension did not run, so the column kept the width set by another window. It now runs there and hides the column, since git draws no bars in Restricted Mode.

## 0.1.0

First release: hides the line decorations column until a visible, tracked file has git changes or unsaved edits, then sizes it to `scm.diffDecorationsGutterWidth`.
