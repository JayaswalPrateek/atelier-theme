# Atelier Panel Toggle

One status bar button that shows and hides the bottom panel: Terminal, Problems, Output, Debug Console. It runs the built-in **View: Toggle Panel** command (⌘J / Ctrl+J), so it works however the panel was opened or closed.

It was made alongside the [Atelier Black](https://marketplace.visualstudio.com/items?itemName=jayaswalprateek.atelier-theme) theme for a minimal layout that keeps its controls in the status bar, but it works with any theme.

## Settings

| Setting | Default | |
|---|---|---|
| `atelierPanelToggle.icon` | `chevron-up` | Any [codicon](https://microsoft.github.io/vscode-codicons/dist/codicon.html) name. |
| `atelierPanelToggle.alignment` | `left` | `left` or `right` side of the status bar. |
| `atelierPanelToggle.priority` | `9999` | Higher sits further left. VS Code puts the source control branch at `10000`, so the default lands right after it. |

## Flip the icon while the panel is open (optional)

Extensions can't tell whether the panel is open, so the icon can't change by itself. If you use a custom CSS loader such as [Custom CSS and JS Loader](https://marketplace.visualstudio.com/items?itemName=be5invis.vscode-custom-css), this rule turns the chevron upside down while the panel is showing:

```css
.monaco-workbench:has(.split-view-view.visible > #workbench\.parts\.panel)
    .statusbar-item[id^="jayaswalprateek.atelier-panel-toggle."] .codicon {
    transform: rotate(180deg);
}
```

It depends on VS Code's internal DOM, so a VS Code release can break it. If it does, the button still works; only the flip stops.

## License

MIT
