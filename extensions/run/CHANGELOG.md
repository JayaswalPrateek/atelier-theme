# Changelog

## Unreleased

- The fish command `cxx` also works on Linux, for use outside the extension: `leak` uses LeakSanitizer, `prof` keeps debug info in the binary, and clang links thin LTO with lld. Nothing changes on macOS.

## 0.2.1

- Inside tode, the run's pane no longer has kitty's green border line between it and the editor. The line is hidden while the pane is open, and kitty's configured border colours come back when it closes or is closed mid-run. Other kitty splits keep their borders.

## 0.2.0

- Inside tode (VS Code drawn in a kitty window), a run opens as a half-height pane under the editor, in tode's own kitty window, instead of a new full-screen kitty. `atelierRun.tode` chooses `below` (default), `right`, `tab` or `window`. Needs kitty's `listen_on`; without it, runs fall back to a full-screen window with a warning.

## 0.1.0

First release.

- Run (`dev`, ⌃⌥R) and Fast (`fast`, ⌃⌥⇧R) status bar buttons, right after Ln/Col, for C++, Python, JS/TS, Go and Java files. They open a full-screen kitty window, return to VS Code when it closes, and a second click replaces the running window.
- `runstat`: per-process measurement on macOS (time, P/E-core split, instructions, cycles, energy, memory, faults, context switches, disk I/O, timelines). It also renders a report with deltas against the previous run of the same file and profile, and `runstat wait-enter` waits silently for Enter (other keys are ignored).
- The fish commands `cxx`, `pyx`, `jsx`, `gox` and `javax` ship in `fish/`. `pyx` always takes its interpreter from uv.
- `gox prof` is an optimized build measured by runstat rather than a pprof profile, because a single Go file can't profile itself without code changes.
