# gox: build and run a single Go file with a profile tuned for one job.
#
#   gox [options] PROFILE FILE [-- PROGRAM ARGS...]
#
# Profiles
#   dev    race detector on (-race): data races stop the program with a report (exit 66)
#   fast   plain optimized build, -trimpath
#   prof   fast build, run under runstat: time, CPU counters, energy, memory report
#   lint   go vet + staticcheck
#   test   go test on FILE (a _test.go file, together with the file it tests)
#
# Options
#   -o, --out PATH      binary path (default build/PROFILE/NAME)
#   -n, --dry-run       print the commands, don't run them
#   --stats FILE        time the build, run under `runstat measure`, write the metrics JSON to FILE
#
# The binary is built first and then run, so what runs (and what runstat measures) is
# your program, not the go tool.
#
# Examples
#   gox dev a.go                gox fast a.go < in.txt
#   gox prof a.go -- 1000       gox test a_test.go
function gox --description 'Build/run Go with a profile: dev fast prof lint test'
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

    argparse 'o/out=' n/dry-run h/help 'stats=' -- $pre
    or return 2

    if set -q _flag_help; or test (count $argv) -lt 1
        sed -n '1,/^function/p' (status filename) | string match -rv '^function' | string replace -r '^# ?' ''
        return 0
    end

    set -l profile $argv[1]
    set -l file $argv[2]
    if not contains -- $profile dev fast prof lint test
        echo "gox: unknown profile '$profile' (dev fast prof lint test)" >&2
        return 2
    end
    if test -z "$file"
        echo "gox: no source file" >&2
        return 2
    end
    if test (count $argv) -gt 2
        echo "gox: one file at a time; program arguments go after --" >&2
        return 2
    end
    set -l dry (set -q _flag_dry_run; and echo 1; or echo 0)

    function __gox_do --no-scope-shadowing
        echo (set_color brblack)"\$ "(string join ' ' -- (string escape -- $argv))(set_color normal) >&2
        test $dry -eq 1; and return 0
        $argv
    end

    switch $profile
        case lint
            __gox_do go vet $file
            and __gox_do staticcheck $file
            set -l st $status
            functions -e __gox_do
            return $st
        case test
            set -l files $file
            set -l sibling (string replace -r '_test\.go$' '.go' -- $file)
            test "$sibling" != "$file"; and test -f $sibling; and set -a files $sibling
            __gox_do go test $files $runargs
            set -l st $status
            functions -e __gox_do
            return $st
    end

    set -l flags
    switch $profile
        case dev
            set flags -race
        case fast prof
            set flags -trimpath
    end

    set -l name (path change-extension '' (path basename $file))
    set -l out build/$profile/$name
    set -q _flag_out; and set out $_flag_out
    test $dry -eq 1; or mkdir -p (path dirname $out)

    set -l stats
    set -l toolchain
    if test $dry -eq 0; and command -q runstat
        if set -q _flag_stats
            set stats $_flag_stats
        else if test $profile = prof
            set stats (mktemp -t gox-prof)
        end
        test -n "$stats"; and set toolchain (go env GOVERSION)
    end

    set -l t0 (test -n "$stats"; and runstat now)
    __gox_do go build $flags -o $out $file
    or begin
        test -n "$stats"; and runstat build-failed --out $stats --build-ns (math (runstat now) - $t0) --toolchain $toolchain
        functions -e __gox_do
        return 1
    end

    set -l st
    if test -n "$stats"
        set -l build_ns (math (runstat now) - $t0)
        echo (set_color brblack)"\$ "(string join ' ' -- (string escape -- $out $runargs))(set_color normal) >&2
        runstat measure --out $stats --build-ns $build_ns --binary $out --toolchain $toolchain \
            --flags=(string join ' ' -- $flags) -- $out $runargs
        set st $status
        if test $profile = prof; and not set -q _flag_stats
            runstat report $stats --source $file --profile prof
            rm -f $stats
        end
    else
        __gox_do $out $runargs
        set st $status
    end
    functions -e __gox_do
    return $st
end
