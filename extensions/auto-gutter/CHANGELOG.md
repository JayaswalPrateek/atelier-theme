# Changelog

## Unreleased

Fix: the column never hid. VS Code refuses to write `editor.lineDecorationsWidth` through the settings API because it is not a registered setting, so the extension now edits `settings.json` directly.

Fix: in Restricted Mode the extension did not run, so the column kept the width set by another window. It now runs there and hides the column, since git draws no bars in Restricted Mode.

## 0.1.0

First release: hides the line decorations column until a visible, tracked file has git changes or unsaved edits, then sizes it to `scm.diffDecorationsGutterWidth`.
