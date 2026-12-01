# jsx: run a JavaScript or TypeScript file with a profile tuned for one job.
#
#   jsx [options] PROFILE FILE [-- PROGRAM ARGS...]
#
# Profiles
#   dev    source maps, stack traces for warnings and uncaught exceptions
#   fast   plain run, nothing extra
#   prof   V8 CPU profile into build/prof/*.cpuprofile (open in Chrome DevTools or VS Code)
#   test   node --test on the file
#   lint   deno lint (works without any config)
#
# Options
#   -R, --runtime node|bun|deno   default node; dev/prof flags apply to node only
#   -n, --dry-run                 print the commands, don't run them
#   --stats FILE                  run under `runstat measure` and write the metrics JSON to FILE
#
# .ts/.mts files run through Node's built-in type stripping (no build step).
#
# Examples
#   jsx dev a.js                  jsx -R bun fast a.ts
#   jsx prof a.mjs -- 1000        jsx test a.test.js
function jsx --description 'Run JS/TS with a profile: dev fast prof test lint'
    set -l pre
    set -l runargs
    set -l seen 0
    for a in $argv
        if test $seen -eq 0; and test "x$a" = x--
            set seen 1
        else if test $seen -eq 0
            set -a pre $a
        else
            set -a runargs $a
        end
    end

    argparse 'R/runtime=' n/dry-run h/help 'stats=' -- $pre
    or return 2

    if set -q _flag_help; or test (count $argv) -lt 1
        sed -n '1,/^function/p' (status filename) | string match -rv '^function' | string replace -r '^# ?' ''
        return 0
    end

    set -l profile $argv[1]
    set -l file $argv[2]
    if not contains -- $profile dev fast prof test lint
        echo "jsx: unknown profile '$profile' (dev fast prof test lint)" >&2
        return 2
    end
    if test -z "$file"
        echo "jsx: no source file" >&2
        return 2
    end
    if test (count $argv) -gt 2
        echo "jsx: one file at a time; program arguments go after --" >&2
        return 2
    end

    set -l rt node
    set -q _flag_runtime; and set rt $_flag_runtime
    if not contains -- $rt node bun deno
        echo "jsx: runtime must be node, bun or deno" >&2
        return 2
    end
    set -l dry (set -q _flag_dry_run; and echo 1; or echo 0)

    function __jsx_do --no-scope-shadowing
        echo (set_color brblack)"\$ "(string join ' ' -- (string escape -- $argv))(set_color normal) >&2
        test $dry -eq 1; and return 0
        $argv
    end

    if test $profile = lint
        __jsx_do deno lint $file
        set -l st $status
        functions -e __jsx_do
        return $st
    end

    set -l flags
    set -l cmd
    switch $rt
        case node
            switch $profile
                case dev
                    set flags --enable-source-maps --trace-warnings --trace-uncaught
                case prof
                    set flags --cpu-prof --cpu-prof-dir=build/prof
                    test $dry -eq 1; or mkdir -p build/prof
                case test
                    set flags --test
            end
            set cmd node $flags $file $runargs
        case bun
            switch $profile
                case test
                    set cmd bun test $file $runargs
                case '*'
                    set cmd bun run $file $runargs
            end
        case deno
            switch $profile
                case test
                    set cmd deno test -A $file $runargs
                case '*'
                    set cmd deno run -A $file $runargs
            end
    end

    set -l st
    if set -q _flag_stats; and test $dry -eq 0; and command -q runstat
        set -l toolchain
        switch $rt
            case node
                set toolchain "Node "(node --version)
            case bun
                set toolchain "Bun "(bun --version)
            case deno
                set toolchain (string replace -r '^deno' Deno -- (deno --version)[1])
        end
        echo (set_color brblack)"\$ "(string join ' ' -- (string escape -- $cmd))(set_color normal) >&2
        runstat measure --out $_flag_stats --toolchain $toolchain --flags=(string join ' ' -- $flags) -- $cmd
        set st $status
    else
        __jsx_do $cmd
        set st $status
    end
    if test $profile = prof; and test $rt = node; and test $dry -eq 0
        set -l latest (ls -t build/prof/*.cpuprofile 2>/dev/null)[1]
        test -n "$latest"; and echo (set_color green)"jsx: CPU profile in $latest"(set_color normal) >&2
    end
    functions -e __jsx_do
    return $st
end
