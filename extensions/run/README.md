# Atelier Run

Two status bar buttons on the bottom right that run the file you're editing in a full-screen [kitty](https://sw.kovidgoyal.net/kitty/) window:

| Button | Profile | What it means |
|---|---|---|
| `play` | `dev` | Safety checks on: checked C++ standard library, Go race detector, Python dev mode, Java assertions, Node source maps and warning traces. |
| `rocket` | `fast` | Optimized, no checks. |

When the program ends, a report shows what it cost: wall time, build time, CPU time and how many cores were busy, performance vs efficiency core share, instructions, IPC, clock, peak memory with a timeline, page faults, energy and average power, context switches and disk I/O. Every run is compared with the previous run of the same file: green is better, red is worse, `≈` is noise when the code hasn't changed. Press Enter and you're back in VS Code; nothing is left running. Closing the window early (⌘W) also stops the program.

It was made alongside the [Atelier Black](https://marketplace.visualstudio.com/items?itemName=jayaswalprateek.atelier-theme) theme, but works with any theme. macOS only.

## Requirements

- kitty, and fish at `/opt/homebrew/bin/fish`.
- `runstat`, the measurer and report renderer, from this folder: `cd runstat && go install .` (puts it in `~/go/bin`).
- A fish command per language that accepts `--stats FILE`: `cxx` (C++), `pyx` (Python), `jsx` (JS/TS), `gox` (Go), `javax` (Java). Each takes `PROFILE FILE [-- ARGS]` and has at least the `dev` and `fast` profiles.

The kitty window uses your own kitty config, so it goes full-screen the way your kitty does (`macos_traditional_fullscreen` decides whether it gets its own Space).

## Settings

| Setting | Default | |
|---|---|---|
| `atelierRun.commands` | `{}` | Extra or replacement commands per file extension, merged over the built-in ones, e.g. `{ ".py": "pyx -p python3.14 {profile} {file}" }`. |
| `atelierRun.kitty` | `/opt/homebrew/bin/kitty` | kitty executable. |
| `atelierRun.priority` | `100` | Position on the right side of the status bar; higher sits further left. |

Both buttons are also commands (**Atelier Run: Run Current File**, **…Optimized**), so they can be bound to keys.

## runstat

`runstat` works on its own too: `runstat -- ./a.out args` runs a program and prints the report. History lives in `~/.local/state/atelier-run/`.

## License

MIT
