# Atelier Run Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two icon buttons in VS Code's status bar run the active C++/Python/JS/Go/Java file in a full-screen kitty window through a per-language fish command, then show a measured, history-aware execution report and return to VS Code on Enter.

**Architecture:** Three layers.
1. **`runstat`** (Go + cgo + lipgloss v2) measures one process and renders the report from JSON plus history.
2. **Five fish commands** (`cxx` existing; `pyx`, `jsx`, `gox`, `javax` new) build/run one file per profile. With `--stats FILE`, they run the program under `runstat measure` and record build metadata.
3. **The Atelier Run extension** (plain JS) maps the file to a command, spawns a separate kitty with a fish wrapper, and reactivates VS Code when kitty exits.

**Tech Stack:**
- Go 1.27 with cgo; `charm.land/lipgloss/v2` v2.1.1 (+ `/table`)
- fish 4; kitty 0.51
- VS Code extension API ^1.90, plain JS, `node:test`

**Spec:** `docs/superpowers/specs/2026-12-01-atelier-run-design.md`

## Global Constraints

- **Platform:** macOS only, Apple Silicon (M5). kitty at `/opt/homebrew/bin/kitty`, fish at `/opt/homebrew/bin/fish`.
- **Fish commands** live in `~/.config/fish/functions/<name>.fish`, which isn't in git. The tests that exercise them live in the repo.
- **Command interface:** `NAME [options] PROFILE FILE [-- PROGRAM ARGS...]`. Every command has profiles `dev` and `fast`, plus `-n/--dry-run`, `-h/--help` (help text = header comment), and `--stats FILE`.
- **Without `--stats`,** every command behaves exactly as before. `cxx`'s existing profiles and options must keep working.
- **Toolchains:** Python 3.15.2 (`python3`), Node 26.14, Go 1.27.4, OpenJDK 27.0.1, `uv`, `ruff`, `pyright`, `pytest`, `deno`, `staticcheck`.
- **No emoji anywhere.** Status-bar icons are codicons `$(play)` (Run → `dev`) and `$(rocket)` (Fast → `fast`), right-aligned, shown only for supported extensions.
- **Report:**
  - Nerd Font glyphs only, coloured with the 16 ANSI palette colours (no truecolor).
  - Deltas are visually separate from current values. No explanatory prose.
  - Rows with unmeasurable values are hidden.
  - Noise band ±3% (±10% when wall < 50 ms) applies only when the source SHA-256 is unchanged.
- **History:** `~/.local/state/atelier-run/`, one JSON Lines file per (absolute path, profile).
- **No VS Code terminal or panel** is ever created by the extension.
- **Re-run and focus:** a second click kills the previous Run kitty (SIGTERM) and starts fresh. When kitty exits, VS Code is activated via its app bundle (derived from `vscode.env.appRoot`).
- **Git:** all repo work goes on branch `atelier-run`. Commit per task, never push.

## Review Focus

1. **Interactive programs** that read stdin (`cin >> n`, `input()`) must get the live terminal while measured. Pinned in Task 1 (`TestStdinPassthrough`).
2. **⌘W or a click on Run mid-run** must leave no orphans: runstat forwards SIGHUP/SIGTERM to the child and exits. Ctrl+C reaches the program, and the report says "interrupted". Pinned in Task 1 (`TestForwardsHangup`, `TestInterrupt`).
3. **File paths with spaces or quotes** (`~/My Code/it's.cpp`) must survive extension → fish → command. Pinned in Task 9 (`wrapper quotes awkward paths`) and Task 4 (`stats_with_spaces`).
4. **Compile errors** produce no stats file. The report must show a red "build failed" header, write no history, and keep the program's diagnostics visible above it. Pinned in Task 3 (`TestRenderBuildFailed`) and Task 4.
5. **Tiny runs** (< 1 ms, zero cycles) must not produce NaN/Inf/"0 GHz". Derived rows are hidden instead. Pinned in Task 3 (`TestRenderTinyRun`).

---

### Task 1: runstat measurement core

**Files:**
- Create: `extensions/run/runstat/go.mod` (module `github.com/JayaswalPrateek/atelier-theme/extensions/run/runstat`, go 1.27)
- Create: `extensions/run/runstat/measure/measure.go`, `measure/rusage_darwin.go` (cgo)
- Create: `extensions/run/runstat/measure/measure_test.go`, `measure/testdata/burn.go`

**Interfaces:**
- Produces:
  - `type Sample struct { TNs int64; CPUNs uint64; FootprintB uint64 }`
  - `type Result struct { Argv []string; WallNs int64; ExitCode int; Signal string; Interrupted bool; UserNs, SysNs, PUserNs, PSysNs uint64; Instructions, Cycles, PInstructions, PCycles uint64; EnergyNJ, PEnergyNJ uint64; PeakFootprintB, MaxRSSB uint64; MinorFaults, MajorFaults, Pageins uint64; VolCtx, InvolCtx uint64; DiskReadB, DiskWriteB uint64; RunnableNs uint64; Samples []Sample }`. All fields carry JSON tags in snake_case.
  - `func Run(argv []string, every time.Duration) (Result, error)`
  - `rusage_darwin.go` exposes `readRusage(pid int) (rusageV6, error)` and `machToNs(uint64) uint64`.

- [ ] **Step 1: Write failing tests** in `measure_test.go`:
  - `TestWall`: `Run([]string{"/bin/sleep","0.2"}, 25*time.Millisecond)` → `WallNs >= 200e6`, `ExitCode == 0`.
  - `TestCounters`: build `testdata/burn.go` (a 300 ms float loop) via `go build` into `t.TempDir()`, then run it → `Instructions > 1e8`, `Cycles > 0`, `EnergyNJ > 0`, `UserNs > 1e8`, `len(Samples) >= 5`, `PeakFootprintB > 0`.
  - `TestExitCode`: `sh -c 'exit 3'` → `ExitCode == 3`, `Signal == ""`.
  - `TestSignal`: `sh -c 'kill -SEGV $$'` → `Signal == "SIGSEGV"`.
  - `TestStdinPassthrough`: set `os.Stdin` to a pipe containing `"42\n"`, run `sh -c 'read x; test "$x" = 42'` → `ExitCode == 0`.
  - `TestForwardsHangup`: start `Run` on `/bin/sleep 30` in a goroutine, send `SIGHUP` to the test process's own pid after 200 ms → `Run` returns within 2 s with `Signal == "SIGHUP"`. Run uses `signal.Notify` for SIGHUP/SIGTERM and forwards them to the child.
  - `TestInterrupt`: same with `SIGINT` sent to the child pid → `Interrupted == true`.
- [ ] **Step 2:** `cd extensions/run/runstat && go test ./measure/` → FAIL (undefined: Run).
- [ ] **Step 3: Implement** `Run`.
  - Start the child with `os/exec` and stdio inherited. Use a monotonic clock for wall time.
  - Run a sampler goroutine calling `readRusage` every `every` until exit.
  - Then `unix.Waitid(P_PID, pid, WEXITED|WNOWAIT)` (golang.org/x/sys/unix). Call `readRusage` once more while it's a zombie, then `syscall.Wait4` for `Rusage`. Note that `ru_maxrss` is bytes on macOS.
  - Ignore SIGINT in runstat while the child runs. The terminal delivers it to the child.
  - `rusage_darwin.go`: `#include <libproc.h>`, `proc_pid_rusage(pid, RUSAGE_INFO_V6, ...)`. Convert `*_time` fields with `mach_timebase_info`. Energy is already nJ.
- [ ] **Step 4:** `go test ./measure/` → PASS.
- [ ] **Step 5:** `git switch -c atelier-run` (first task only), then `git add extensions/run/runstat && git commit -m "Add runstat measurement core"`.

### Task 2: history and comparison

**Files:**
- Create: `extensions/run/runstat/history/history.go`, `history/history_test.go`

**Interfaces:**
- Consumes: `measure.Result`
- Produces:
  - `type Build struct { TimeNs int64; BinaryB int64; Toolchain string; Flags string; Failed bool }`
  - `type Record struct { Time time.Time; Source string; Profile string; SHA256 string; Build *Build; Run *measure.Result }`
  - `func Dir() string` (honours `XDG_STATE_HOME`, else `~/.local/state/atelier-run`)
  - `func Load(dir, source, profile string) ([]Record, error)` (oldest first)
  - `func Append(dir string, r Record) error`
  - `type Verdict int` (`Better`, `Worse`, `Noise`, `Changed`)
  - `type Delta struct { Metric string; Cur, Prev float64; Pct float64; Verdict Verdict }`
  - `func Compare(cur, prev Record) []Delta`
  - `func Best(h []Record) (wallNs int64, ok bool)`

- [ ] **Step 1: Write failing tests:**
  - `TestRoundTrip`: Append 3 records for `/a/b c.cpp` and `dev` plus 1 for `fast` → `Load` returns 3, in order.
  - `TestKeyIsolation`: different path or profile → separate files. The file name is the first 16 hex characters of sha256(path + "\x00" + profile) + ".jsonl".
  - `TestNoiseSameSource`: same SHA, wall 100 ms → 102 ms → `Noise`.
  - `TestTinyRunNoise`: same SHA, 10 ms → 10.9 ms (+9%) → `Noise`.
  - `TestBetterWorse`: same SHA, 100 → 90 → `Better` (Pct −10). 100 → 120 → `Worse`. IPC 2.0 → 2.5 → `Better`, because higher is better for `ipc`.
  - `TestChangedSource`: different SHA → there's no Noise. A ±2% change is `Better` or `Worse`.
  - `TestSkipsMissing`: prev has `Run == nil` (build failed) → `Compare` returns nil.
  - `TestCorruptLine`: a garbage line in the file is skipped, not fatal.
- [ ] **Step 2:** `go test ./history/` → FAIL.
- [ ] **Step 3: Implement.** Compared metrics:
  - Lower is better: `wall`, `build`, `cpu`, `instructions`, `peak_memory`, `energy`, `major_faults`.
  - Higher is better: `ipc`.
  - Skip any metric where either side is 0.
- [ ] **Step 4:** `go test ./history/` → PASS.
- [ ] **Step 5:** Commit `"Add runstat history and run comparison"`.

### Task 3: the report renderer

**Files:**
- Create: `extensions/run/runstat/report/report.go`, `report/format.go`, `report/report_test.go`, `report/testdata/*.golden`

**Interfaces:**
- Consumes: `history.Record`, `history.Compare`, `history.Best`
- Produces: `func Render(cur history.Record, hist []history.Record, other *history.Record, width int) string`
  - `hist` is the earlier records for the same path and profile.
  - `other` is the latest record for the other profile (`dev`↔`fast`) with the same SHA, or nil.

Creative freedom (spec Part 3). Fixed points:
- Header: status glyph, file name, profile, toolchain; run number, code changed/unchanged.
- Current values grouped as time / CPU / memory / energy & OS / build.
- Deltas visually separate, coloured green −, red +, dim ≈. A new-best marker.
- A last-10 wall sparkline. CPU-busy and memory timelines from `Samples`.
- A Run-vs-Fast footer when `other != nil`.
- At `width < 100` the delta block stacks below the main block.
- Derived values: cores busy = (user + sys) / wall; IPC = instr / cycles; GHz = cycles / (user + sys); W = energy / wall; P-share = (PUser + PSys) / (User + Sys).
- Use `lipgloss` and `lipgloss/table`, ANSI colours `lipgloss.ANSIColor(0..15)` only, and Nerd Font glyphs (e.g. `` check, `` cross, `` clock, `` cpu, `` energy, `` memory).

- [ ] **Step 1: Write failing tests:**
  - All tests set `lipgloss` to the ASCII colour profile and compare with goldens via `-update`.
  - Fixtures cover: a normal dev run with 10 history records, at width 120 and at width 80.
  - `TestRenderCrash`: `Signal == "SIGSEGV"` → the output contains `SIGSEGV` and the cross glyph.
  - `TestRenderBuildFailed`: `Build.Failed`, `Run == nil` → it contains `build failed` and has no metric rows.
  - `TestRenderTinyRun`: `WallNs = 400_000`, `Cycles = 0` → the output has no `NaN`, `Inf` or `GHz`.
  - `TestRenderNoHistory`: empty `hist` → no delta block, and it contains `first run`.
  - `TestRenderFastVsDev`: `other` set → it contains `×` and `faster` (or `slower`).
  - `TestNoEmoji`: every rune in every golden is < U+1F000.
  - `TestWidth`: no line in any golden exceeds its width (measured with `lipgloss.Width`).
- [ ] **Step 2:** `go test ./report/` → FAIL.
- [ ] **Step 3: Implement `Render`** and the formatting helpers in `format.go`: SI units (ns/µs/ms/s; B/KB/MB/GB; G instructions; J/mJ), sparkline, bar.
- [ ] **Step 4:** `go test ./report/ -update`. Inspect the goldens by eye with `cat report/testdata/*.golden`, then run `go test ./...` → PASS.
- [ ] **Step 5:** Commit `"Add runstat report renderer"`.

### Task 4: runstat CLI, install, and `cxx --stats`

**Files:**
- Create: `extensions/run/runstat/main.go`, `extensions/run/runstat/main_test.go`
- Modify: `~/.config/fish/functions/cxx.fish` (options parsing at line ~43; the plain run branch at lines ~231-240)
- Create: `extensions/run/test/commands.fish` (shared fish test runner, plain `test`/`string match`, exits non-zero on failure), `extensions/run/test/fixtures/{hello.cpp,bad.cpp,reads.cpp}`

**Interfaces:**
- Produces the CLI:
  - `runstat measure --out FILE [--build-ns N] [--binary PATH] [--toolchain S] [--flags S] -- ARGV...` writes a `history.Record` JSON (without SHA or profile). It exits with the child's code, or 128 + signal.
  - `runstat build-failed --out FILE --build-ns N --toolchain S` writes a Record with `Build.Failed`.
  - `runstat report [FILE] --source PATH --profile P` reads FILE (a missing file means build failed), fills in SHA and profile, loads history, renders at `$COLUMNS` or the terminal width, then appends.
  - `runstat -- ARGV...` = measure to a temp file + report with `--source ARGV[0] --profile adhoc`.
- Produces `cxx --stats FILE` (applies to `dev san tsan release fast prof` when `-r` is set):
  - Time the compile step and write `build-failed` on compile failure.
  - Run the binary via `runstat measure` with build metadata: toolchain from `$cc --version | head -1`, flags = the profile's `$flags` joined.

- [ ] **Step 1: Write failing tests:**
  - `main_test.go` `TestReportMissingFile`: runs `report` with a nonexistent FILE → exit 0, output contains `build failed`, no history written (`XDG_STATE_HOME` set to a temp dir).
  - `commands.fish` cases:
    - `cxx_stats_dev`: `cxx --stats $tmp -r dev fixtures/hello.cpp` → `$tmp` is JSON, `jq .build.time_ns > 0`, `.run.exit_code == 0`.
    - `cxx_stats_bad`: `bad.cpp` → `jq .build.failed == true`.
    - `cxx_no_stats_unchanged`: `cxx -n -r dev hello.cpp` output is identical to the output saved before the change (capture it in Step 0).
    - `stats_with_spaces`: copy hello.cpp to `"$tmpdir/my dir/it's.cpp"` → still works.
    - `cxx_reads_stdin`: `echo 5 | cxx --stats $tmp -r dev reads.cpp` → exit 0.
- [ ] **Step 0:** save `cxx -n -r dev hello.cpp` output to `test/fixtures/cxx-dryrun.before`.
- [ ] **Step 2:** `go test ./... && fish test/commands.fish cxx` → FAIL.
- [ ] **Step 3: Implement** `main.go` (flag parsing with the stdlib `flag` package per subcommand) and the `cxx --stats` changes (add `'stats='` to argparse).
- [ ] **Step 4:** `go install ./` from `extensions/run/runstat` (`which runstat` → `~/go/bin/runstat`). Then `go test ./... && fish test/commands.fish cxx` → PASS.
- [ ] **Step 5:** Commit the repo files: `"Add runstat CLI and cxx --stats"`. `cxx.fish` is outside git; keep a backup at `cxx.fish.bak-2026-12-01-stats` before editing.

### Task 5: `pyx`

**Files:**
- Create: `~/.config/fish/functions/pyx.fish`
- Modify: `extensions/run/test/commands.fish` (add `pyx` cases); fixtures `hello.py`, `script723.py` (with a `# /// script` block, `dependencies = []`), `bad.py`

**Profiles:**
- `dev` = `python3 -X dev -W error::ResourceWarning FILE`
- `fast` = `python3 -O FILE`
- `prof` = `python3 -m cProfile -s cumtime FILE`
- `lint` = `ruff check FILE; pyright FILE`
- `test` = `pytest FILE`

**Options:**
- `-p/--python PATH` overrides the interpreter.
- A `# /// script` header switches to `uv run --script` (with `--python` respected).
- `--stats` wraps the interpreter with `runstat measure --toolchain "Python X.Y.Z" --flags <profile flags>` and `--build-ns 0`.

- [ ] **Step 1:** Add `commands.fish` cases:
  - `pyx_dev`
  - `pyx_fast_strips_asserts`: a file with `assert False` exits 0 under `fast` and 1 under `dev`
  - `pyx_723_uses_uv`: `pyx -n dev script723.py` prints `uv run --script`
  - `pyx_stats`: `.run.exit_code == 0`, `.build.toolchain` starts with `Python 3.15`
  - `pyx_args`: `pyx dev hello.py -- a b` prints `['a', 'b']`
  - `pyx_help`: `pyx -h` prints the header
- [ ] **Step 2:** `fish test/commands.fish pyx` → FAIL.
- [ ] **Step 3:** Implement `pyx.fish` mirroring `cxx.fish`'s structure: the `--` split, argparse, the `__x_do` echo-then-run helper, help from the header.
- [ ] **Step 4:** `fish test/commands.fish pyx` → PASS.
- [ ] **Step 5:** Commit the test changes: `"Add pyx tests"`.

### Task 6: `jsx`

**Files:**
- Create: `~/.config/fish/functions/jsx.fish`
- Modify: `test/commands.fish`; fixtures `hello.js`, `hello.ts`, `throws.mjs`

**Profiles:**
- `dev` = `node --enable-source-maps --trace-warnings --trace-uncaught FILE`
- `fast` = `node FILE`
- `prof` = `node --cpu-prof --cpu-prof-dir=build/prof FILE`, then print the path
- `test` = `node --test FILE`
- `lint` = `deno lint FILE`

**Options:**
- `-R/--runtime node|bun|deno`:
  - bun: `bun run FILE`
  - deno: `deno run -A FILE`
  - `dev` flags apply to node only.
- `.ts`/`.mts` rely on Node's built-in type stripping.
- `--stats` toolchain = `Node vX` / `Bun X` / `Deno X`.

- [ ] **Step 1:** cases `jsx_dev_js`, `jsx_dev_ts`, `jsx_runtime_bun`, `jsx_throw_nonzero`, `jsx_stats`, `jsx_prof_writes_cpuprofile`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `"Add jsx tests"`.

### Task 7: `gox`

**Files:**
- Create: `~/.config/fish/functions/gox.fish`
- Modify: `test/commands.fish`; fixtures `hello.go`, `race.go` (an unsynchronised counter in 2 goroutines), `hello_test.go`

**Profiles:**
- `dev` = `go build -race -o build/dev/NAME FILE`, then run
- `fast` = `go build -trimpath -o build/fast/NAME FILE`, then run
- `prof` = see the note below
- `lint` = `go vet FILE && staticcheck FILE`
- `test` = `go test FILE` (FILE being a `_test.go` file plus its sibling)

Note on `prof`: a single file can't be profiled without code changes, so `prof` = `fast` built with `-gcflags=all=-l=0`. It runs under `runstat` only and prints the runstat report. Drop pprof. This decision deviates from the spec table; record it in the CHANGELOG.

`--stats`: build time, binary size, toolchain `go1.27.4`, flags.

- [ ] **Step 1:** cases `gox_dev`, `gox_race_detected` (race.go under `dev` exits 66 and its output contains `DATA RACE`), `gox_fast_binary_exists`, `gox_stats` (`.build.binary_b > 0`), `gox_lint`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `"Add gox tests"`.

### Task 8: `javax`

**Files:**
- Create: `~/.config/fish/functions/javax.fish`
- Modify: `test/commands.fish`; fixtures `Hello.java`, `Assert.java`

**Profiles:**
- `dev` = `java -ea -XX:+ShowCodeDetailsInExceptionMessages FILE`
- `fast` = `java FILE`
- `lint` = `javac -Xlint:all -Werror -d (mktemp -d) FILE`
- `prof` = `java -XX:StartFlightRecording=filename=build/prof/NAME.jfr,settings=profile FILE`, then `jfr summary`

`--stats` toolchain = the first line of `java -version`.

- [ ] **Step 1:** cases `javax_dev`, `javax_fast_no_asserts` (`Assert.java` exits 0 under `fast` and 1 under `dev`), `javax_lint_fails_on_warning`, `javax_stats`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `"Add javax tests"`.

### Task 9: Atelier Run extension

**Files:**
- Create: `extensions/run/package.json` (copy `panel-toggle`'s fields: name `atelier-run`, display name `Atelier Run`, version 0.1.0, `extensionKind ["ui"]`, `onStartupFinished`, vsce/ovsx scripts)
- Create: `extensions/run/lib.js`, `extensions/run/extension.js`, `extensions/run/test/lib.test.js`
- Create: `extensions/run/.vscodeignore` (exclude `runstat/`, `test/`, `*.vsix`), `README.md`, `CHANGELOG.md`, `LICENSE` (copy from panel-toggle)

**Interfaces:**
- Produces in `lib.js`:
  - `DEFAULT_COMMANDS`, keyed by extension:
    - `.cpp .cc .cxx .c++` → `cxx -r {profile} {file}`
    - `.py` → `pyx {profile} {file}`
    - `.js .mjs .cjs .ts .mts` → `jsx {profile} {file}`
    - `.go` → `gox {profile} {file}`
    - `.java` → `javax {profile} {file}`
  - `function commandFor(filePath, profile, map) -> string | null`. It inserts `--stats "$s"` right after the command name and substitutes `{file}` with a fish-escaped path.
  - `function fishQuote(s) -> string` (single quotes, escaping `\` and `'`)
  - `function wrapperScript(cmd, filePath, profile) -> string`. The fish source does: `set s (mktemp -t atelier-run)`; run cmd; `runstat report $s --source <quoted> --profile <p>`; `rm -f $s`; `read -s -P '' _`.
  - `function kittyArgs(kittyPath, dir, title, script) -> string[]`, which builds `-o macos_quit_when_last_window_closed=yes --start-as=fullscreen --title T --directory D /opt/homebrew/bin/fish --login -c SCRIPT`.
  - `function appBundleFrom(appRoot) -> string`, which walks up to the first `*.app`.
- Settings: `atelierRun.commands` (object, merged over the defaults), `atelierRun.kitty` (default `/opt/homebrew/bin/kitty`), `atelierRun.priority` (default `100`, right side).

- [ ] **Step 1: Write failing `node:test` tests:**
  - `commandFor` maps every extension above. It returns null for `.h` and `.txt`, and is case-insensitive for `.CPP`.
  - `wrapper quotes awkward paths`: a path with a space and an apostrophe round-trips through `fish -c 'echo <quoted>'`. Test it by actually running fish.
  - `kittyArgs` contains `--start-as=fullscreen` and `macos_quit_when_last_window_closed=yes`.
  - `appBundleFrom('/Applications/Visual Studio Code.app/Contents/Resources/app')` → `'/Applications/Visual Studio Code.app'`.
  - User overrides in the commands map win over the defaults.
- [ ] **Step 2:** `node --test extensions/run/test/` → FAIL.
- [ ] **Step 3: Implement `extension.js`:**
  - Two status-bar items, right-aligned: `$(play)` with tooltip "Run" and `$(rocket)` with tooltip "Run optimized". Command IDs are `atelierRun.run` and `atelierRun.fast`.
  - Show or hide them on `onDidChangeActiveTextEditor` using `commandFor !== null`.
  - On click:
    - Untitled file → `showWarningMessage` and stop.
    - Otherwise `await doc.save()` if dirty.
    - If a previous child exists, `kill('SIGTERM')` it.
    - `spawn(kitty, kittyArgs(...), {detached: true, stdio: 'ignore'})`.
  - On the child's `exit`, `spawn('open', ['-a', appBundleFrom(vscode.env.appRoot)])`, but only if this child is still the current one (a re-run must not steal focus).
  - In `deactivate`, kill the child.
- [ ] **Step 4:** `node --test extensions/run/test/` → PASS.
- [ ] **Step 5:** Commit `"Add Atelier Run extension"`.

### Task 10: Package, install, end-to-end check

**Files:**
- Modify: `extensions/run/README.md`, `CHANGELOG.md` (final wording; mention that `runstat` installs with `go install` and that the fish commands are prerequisites)

- [ ] **Step 1:** `cd extensions/run && npm run package` → produces `atelier-run-0.1.0.vsix`. Then `code --install-extension atelier-run-0.1.0.vsix` → "successfully installed".
- [ ] **Step 2: Manual E2E in VS Code** (reload the window first). For each fixture `hello.cpp`, `hello.py`, `hello.ts`, `hello.go`, `Hello.java`, click the play button, then the rocket button. Expected each time:
  - kitty opens full-screen in the same Space
  - the report renders
  - Enter closes the window and VS Code is in front
  - `pgrep -fl 'atelier-run|runstat'` prints nothing
- [ ] **Step 3: Mid-run checks** with `reads.cpp`:
  - Type input → the program receives it.
  - ⌘W mid-run → no processes are left (`pgrep`), and VS Code is in front.
  - Click the play button twice quickly → only one kitty window remains.
- [ ] **Step 4:** Run the second build of each file again and confirm the deltas appear and are coloured. Edit the file → the report says "code changed".
- [ ] **Step 5:** Commit `"Document and package Atelier Run 0.1.0"`. Don't publish to the Marketplace; that's the user's decision.
