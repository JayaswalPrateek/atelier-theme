# Changelog

## 0.1.0

First release.

- Run (`dev`, ⌃⌥R) and Fast (`fast`, ⌃⌥⇧R) status bar buttons, right after Ln/Col, for C++, Python, JS/TS, Go and Java files. They open a full-screen kitty window, return to VS Code when it closes, and a second click replaces the running window.
- `runstat`: per-process measurement on macOS (time, P/E-core split, instructions, cycles, energy, memory, faults, context switches, disk I/O, timelines). It also renders a report with deltas against the previous run of the same file and profile, and `runstat wait-enter` waits silently for Enter (other keys are ignored).
- The fish commands `cxx`, `pyx`, `jsx`, `gox` and `javax` ship in `fish/`. `pyx` always takes its interpreter from uv.
- `gox prof` is an optimized build measured by runstat rather than a pprof profile, because a single Go file can't profile itself without code changes.
