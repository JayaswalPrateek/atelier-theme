# Atelier Run — design

Date: 2026-12-01 · Status: approved 2026-12-01

## Intent

Run the file I'm editing in a real, full-screen kitty terminal instead of VS Code's cramped
integrated terminal, with one click from the status bar, for every language I use. When the
program ends I read the output, press Enter, and I'm back in VS Code with nothing left running.

Two parts:

1. **One fish command per language**, in the spirit of `cxx`: build/run a single file with a
   named flag profile. `cxx` (C++) exists; add `pyx` (Python), `jsx` (JavaScript/TypeScript),
   `gox` (Go), `javax` (Java).
2. **Atelier Run**, a new companion extension in `~/Code/atelier/extensions/run/`, with a couple
   of status-bar buttons that hand the active file to the right command inside a kitty window.

## Goals

- Same buttons, same meaning, for C++, Python, JS/TS, Go, Java.
- kitty opens full-screen **in the same Space** as VS Code (the user's existing
  `macos_traditional_fullscreen yes`; no new Space).
- After the program exits: show exit status, wall time and peak memory, then "Press Enter to
  close". Enter closes the window, the kitty process exits, VS Code is brought back to front.
- No leftovers: no stray kitty processes, no VS Code terminal tabs, no panel flicker.
- The fish commands are useful on their own in any terminal, like `cxx`.

## Non-goals

- Projects / build systems: no `go.mod`, `package.json`, `pyproject.toml`, Maven or Gradle
  awareness. Single file in, program out. (Go and Java single-file runs still work from inside
  a module/package folder as long as the file only needs the standard library.)
- Debugging (breakpoints) — VS Code's debugger already does that.
- Feeding input files automatically (`< in.txt`); the program gets the live terminal as stdin.
- Linux/Windows support.

## Anti-goals (would make it a failure even if it "works")

- Any visible VS Code terminal or panel flash on click.
- Orphaned processes after closing the window, including when the window is closed with ⌘W
  mid-run.
- Losing focus to some other app instead of VS Code after closing.
- More than a few buttons.

## Approaches considered

- **Buttons — Project Actions vs own extension.** Project Actions (`julynx.project-actions`)
  runs every command by creating a VS Code terminal and typing into it, so each click flashes
  the panel. The user rejected the flicker and had it uninstalled (done). **Chosen: own
  extension**, spawning kitty directly from the extension host.
- **Commands — one per language vs one combined command.** **Chosen: one per language**
  (`pyx`, `jsx`, `gox`, `javax` next to `cxx`). Each language's tools and flags differ too much
  for one readable file.

## Part 1 — the fish commands

Location: `~/.config/fish/functions/<name>.fish` (autoloaded; not in a git repo). Same shape as
`cxx`: header comment doubles as `--help`; `argparse`; everything after `--` goes to the
program; `-n/--dry-run` prints commands; each command echoes the command it runs in grey
before running it; outputs go to `build/<profile>/` next to the source only when something is
compiled.

Common interface: `NAME [options] PROFILE FILE [-- PROGRAM ARGS...]`
Common profiles every command must have: **`dev`** and **`fast`** (the buttons use only these).

| Command | `dev` (Run button) | `fast` (Fast button) | Extra profiles |
|---|---|---|---|
| `cxx` (exists) | `-r dev`: -O0, checked libc++, pattern-init | `-r fast`: -O3, -mcpu=native, LTO | san tsan leak release prof pgo cov lint |
| `pyx` | `python3 -X dev -W error::ResourceWarning` (asyncio debug, faulthandler, resource warnings) | `python3 -O` (asserts stripped) | `prof` (cProfile, sorted by cumulative time), `lint` (ruff check + pyright), `test` (pytest on the file) |
| `jsx` | `node --enable-source-maps --trace-warnings --trace-uncaught` (TS via Node's built-in type stripping) | `node` plain | `prof` (`--cpu-prof` into `build/prof/`), `test` (`node --test`), `lint` (`deno lint`, zero-config) |
| `gox` | `go run -race` | `go build -trimpath` to `build/fast/NAME`, then run it | `prof` (CPU profile + `go tool pprof -top`), `lint` (`go vet` + `staticcheck`), `test` (`go test` on the file) |
| `javax` | `java -ea -XX:+ShowCodeDetailsInExceptionMessages FILE.java` (source launcher) | `java FILE.java` (no `-ea`) | `lint` (`javac -Xlint:all -Werror -d` temp dir), `prof` (JFR recording to `build/prof/`) |

Python: if the file has a PEP 723 `# /// script` block, run via `uv run --script` instead of
`python3` so its inline dependencies install. `-p/--python PATH` overrides the interpreter.
JS: `.ts/.mts` go through Node's type stripping; `-R/--runtime node|bun|deno` switches runtime.
All tools above are installed (checked 2026-12-01: Python 3.15.2, Node 26.14, Go 1.27.4,
OpenJDK 27.0.1, ruff, pyright, pytest, eslint, deno, staticcheck, golangci-lint).

## Part 2 — the Atelier Run extension

Location: `~/Code/atelier/extensions/run/`, plain JS, no dependencies, same layout and
`package.json` conventions as `panel-toggle` (publisher `jayaswalprateek`, `extensionKind: ui`,
`onStartupFinished`, vsce/ovsx scripts, README, CHANGELOG, LICENSE).

**Buttons** (right side of the status bar, icons only, tooltip explains):

- `$(play)` → **Run**, profile `dev` (tooltip "Run with safety checks in kitty")
- `$(rocket)` → **Fast**, profile `fast` (tooltip "Run optimized in kitty")

Both are codicons (VS Code's icon font, not emoji), so they take the theme's status-bar colour.

Shown only while the active editor's file has a supported extension; hidden otherwise.
Also registered as commands (`atelierRun.run`, `atelierRun.fast`) so they can be bound to keys.

**File → command map** (setting `atelierRun.commands`, defaults):
`.cpp .cc .cxx .c++` → `cxx -r {profile} {file}`; `.py` → `pyx {profile} {file}`;
`.js .mjs .cjs .ts .mts` → `jsx {profile} {file}`; `.go` → `gox {profile} {file}`;
`.java` → `javax {profile} {file}`.

**On click:**

1. Save the active document if dirty (untitled files: show a message and stop).
2. If a previous Atelier Run window is still open, kill it (SIGTERM its kitty process) and
   start fresh — every click is a clean re-run.
3. Spawn a **separate kitty instance** (not the user's main kitty), detached from VS Code:
   `kitty -o macos_quit_when_last_window_closed=yes --start-as=fullscreen --title "Run: NAME"
   --directory <file's folder> fish -c '<wrapper>'`.
   The wrapper runs the mapped command with `--stats <tmp json>`, then `runstat report` renders
   the execution report (Part 3), then waits for Enter and exits.
4. When that kitty process exits (Enter, ⌘W, or crash), bring VS Code to front by activating
   its own app bundle (derived from `vscode.env.appRoot`, so Insiders works too).

**Settings:** `atelierRun.commands`, `atelierRun.kitty` (path, default `/opt/homebrew/bin/kitty`),
`atelierRun.alignment`, `atelierRun.priority`.

## Part 3 — measurement and the execution report

The user wants a report that looks clean, reads easily, and gives HPC-level detail. It should
be tabular, with deltas against the previous run kept apart from the current run's numbers.
No explanatory prose, no emoji. Icons are Nerd Font glyphs (kitty's font is RecMonoCasual Nerd
Font Mono), coloured only with the terminal's 16 ANSI colours so they follow the kitty theme.

### `runstat` — Go + Charm

- **Source:** `~/Code/atelier/extensions/run/runstat/`, its own Go module.
- **Install:** `go install` puts it in `~/go/bin`, which is on PATH. It is not shipped inside
  the `.vsix`.
- **Rendering:** `charm.land/lipgloss/v2` (v2.1.1) and its `table` package for layout, borders,
  alignment and colour. Sparklines and bars are drawn with Unicode block characters, so there
  are no extra chart dependencies.
- **No Bubble Tea:** the report is printed once. The "press Enter" wait stays in the wrapper.
- **Measurement:** uses `proc_pid_rusage` through cgo (`<libproc.h>`).

`runstat measure --out FILE -- PROGRAM ARGS...`:
- Fork/exec the program with the terminal as its stdin/stdout, so interactive programs work.
- Wall time from a monotonic clock.
- While it runs, sample `proc_pid_rusage` every ~25 ms for CPU-busy and memory timelines.
- When it exits, use `waitid(WEXITED|WNOWAIT)` so the process is still a zombie, then read
  `RUSAGE_INFO_V6`. Verified on this M5 on 2026-12-01: it gives instructions, cycles, P-core vs
  E-core time/instructions/cycles, energy in nJ, lifetime peak footprint, page-ins, disk bytes,
  runnable time.
- Then reap with `wait4` for max RSS, minor/major faults, and voluntary/involuntary context
  switches.
- Write JSON with the exit code or signal.

`runstat report FILE --source PATH --profile NAME`:
- Renders the report.
- Appends a record to history.

`runstat -- PROG` measures and reports in one step, for use by hand.

Each language command gets a `--stats FILE` option. With it, only the **run step** goes through
`runstat measure`, and the command records a `build` section: build time, binary size,
toolchain and version, and the profile's key flags. Without it, the command behaves exactly as
today. `go run` is replaced by build-then-run, so the measured process is the program. Python,
Java and Node are measured as the interpreter/JVM process.

### Layout — the builder's creative call

The user gave full creative freedom (2026-12-01): the mockup and rules below are inspiration,
not a spec. The bar is "informative and presented beautifully". Keep the fixed points: no emoji,
ANSI-palette colours only, deltas visually separate from current values, no explanatory prose,
hides unmeasurable values. Everything else (arrangement, grouping, widgets, extra metrics) is
open.

Inspiration (glyphs shown as plain symbols here):

```
  ✓ main.cpp  dev  clang 23.1.6                                   run #14  code unchanged

  ╭──────────────┬─────────────────────────────────╮  ╭───────────┬────────────╮
  │ wall         │ 372 ms                          │  │ vs last   │ last 10    │
  │ build        │ 912 ms                          │  ├───────────┼────────────┤
  ├──────────────┼─────────────────────────────────┤  │   −8.4%   │ ▃▄▃▃▂▂▃▂▂▁ │
  │ cores busy   │ 1.00 / 10   ██░░░░░░░░          │  │     ≈     │            │
  │ p / e cores  │ 100% / 0%                       │  │     ≈     │            │
  │ instructions │ 4.74 G                          │  │   −2.1%   │            │
  │ ipc          │ 7.2                             │  │   +0.3    │            │
  │ clock        │ 3.9 GHz                         │  │     ≈     │            │
  ├──────────────┼─────────────────────────────────┤  ├───────────┼────────────┤
  │ peak memory  │ 85.9 MB   ▁▂▄▆██▇▅              │  │  +12.0%   │            │
  │ page faults  │ 6.3 k  ·  89 major              │  │     ≈     │            │
  ├──────────────┼─────────────────────────────────┤  ├───────────┼────────────┤
  │ energy       │ 1.20 J  ·  3.2 W                │  │   −7.9%   │            │
  │ ctx switches │ 10 vol  ·  37 invol             │  │     ≈     │            │
  │ disk         │ 44 KB in  ·  0 B out            │  │     ≈     │            │
  │ binary       │ 412 KB                          │  │     ≈     │            │
  ╰──────────────┴─────────────────────────────────╯  ╰───────────┴────────────╯
  fast vs dev on this code   4.8× faster   1.3 J less                         ⏎ close
```

Starting ideas, all negotiable:
- **Header line:** status glyph, file, profile, toolchain on the left; run number and "code
  changed / unchanged" on the right.
- **Two tables side by side,** row-aligned:
  - Left: this run, grouped into time / CPU / memory / energy & OS, with thin separators
    between groups.
  - Right: deltas vs the previous run of the same file and profile, plus the last-10 wall-time
    sparkline.
  - Under ~100 columns, the delta table stacks below the main one instead.
- **Colours** are ANSI palette only:
  - Better (lower time, memory or energy; higher IPC) is green with −. Worse is red with +.
  - Noise is dim "≈": same source hash and inside the noise band (default ±3%, wider for runs
    under 50 ms).
  - A new best wall time gets an accent glyph.
- **Exit:** a green check glyph for 0. Otherwise a red cross glyph with the code or signal name
  (`SIGSEGV`, `SIGABRT`, `killed`) in the header.
- **History:** JSON Lines in `~/.local/state/atelier-run/`, keyed by absolute path + profile,
  storing the source SHA-256 and all metrics.
- **Run vs Fast:** a footer line when both profiles have a record for the current source hash.
- **Derived metrics:** cores busy = CPU time ÷ wall; IPC = instructions ÷ cycles; clock =
  cycles ÷ CPU time; W = energy ÷ wall.
- **Missing values:** rows whose value can't be measured are hidden, not shown as 0.

## Constraints

- macOS only; kitty 0.51 at `/opt/homebrew/bin/kitty`; fish at `/opt/homebrew/bin/fish`.
- The extension must start fish as a login shell (or set PATH itself) so `~/.local/bin`,
  `~/go/bin`, openjdk etc. are on PATH — VS Code's environment may lack them.
- Must not touch the user's main kitty windows or config.
- No terminal or panel inside VS Code is ever created.

## Calls I made (please check)

- Two icon buttons, **Run** (with safety checks) and **Fast** (optimized, no checks), with the
  same meaning in every language. Lint already shows live in the editor, so it isn't a button.
- Command names `pyx`, `jsx`, `gox`, `javax`.
- A second click while a run is open replaces it rather than opening another window.
- `jsx` covers TypeScript too.
- Build and run are measured separately; only the program itself is profiled (Part 3).
- `runstat` in Go with lipgloss v2 rather than Python: the user asked for Charm-style widgets.
- Exact rows, grouping and glyph choices in Part 3.

## Left to the builder

Exact flag lists inside each profile beyond the table, the report's exact layout, colours,
wording and any extra metrics in the same spirit, error messages, README wording, and how the
extension finds the VS Code app bundle.
