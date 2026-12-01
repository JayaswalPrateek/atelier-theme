# javax: run a single Java file (no Maven/Gradle) with a profile tuned for one job.
#
#   javax [options] PROFILE FILE [-- PROGRAM ARGS...]
#
# Profiles
#   dev    assertions on (-ea), helpful NullPointerException messages
#   fast   plain run, assertions off
#   prof   Java Flight Recorder (profile settings) into build/prof/NAME.jfr, then a summary
#   lint   javac with every lint warning on, warnings fail the build
#
# Options
#   -n, --dry-run       print the commands, don't run them
#   --stats FILE        run under `runstat measure` and write the metrics JSON to FILE
#
# Runs through the source-file launcher (`java File.java`): compiled in memory, no .class
# files left behind. Classes in other files of the same folder are found automatically.
#
# Examples
#   javax dev Main.java         javax fast Main.java < in.txt
#   javax lint Main.java        javax prof Main.java -- 1000
function javax --description 'Run a Java file with a profile: dev fast prof lint'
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

    argparse n/dry-run h/help 'stats=' -- $pre
    or return 2

    if set -q _flag_help; or test (count $argv) -lt 1
        sed -n '1,/^function/p' (status filename) | string match -rv '^function' | string replace -r '^# ?' ''
        return 0
    end

    set -l profile $argv[1]
    set -l file $argv[2]
    if not contains -- $profile dev fast prof lint
        echo "javax: unknown profile '$profile' (dev fast prof lint)" >&2
        return 2
    end
    if test -z "$file"
        echo "javax: no source file" >&2
        return 2
    end
    if test (count $argv) -gt 2
        echo "javax: one file at a time; program arguments go after --" >&2
        return 2
    end
    set -l dry (set -q _flag_dry_run; and echo 1; or echo 0)

    function __javax_do --no-scope-shadowing
        echo (set_color brblack)"\$ "(string join ' ' -- (string escape -- $argv))(set_color normal) >&2
        test $dry -eq 1; and return 0
        $argv
    end

    if test $profile = lint
        set -l tmp (mktemp -d)
        __javax_do javac -Xlint:all -Werror -d $tmp $file
        set -l st $status
        rm -rf $tmp
        functions -e __javax_do
        return $st
    end

    set -l name (path change-extension '' (path basename $file))
    set -l flags
    switch $profile
        case dev
            set flags -ea -XX:+ShowCodeDetailsInExceptionMessages
        case prof
            test $dry -eq 1; or mkdir -p build/prof
            set flags -XX:StartFlightRecording=filename=build/prof/$name.jfr,settings=profile
    end
    set -l cmd java $flags $file $runargs

    set -l st
    if set -q _flag_stats; and test $dry -eq 0; and command -q runstat
        # `openjdk version "27.0.1.1" 2026-11-17` → `OpenJDK 27.0.1.1`
        set -l toolchain (java -version 2>&1)[1]
        set -l jv (string match -r '^(\S+) version "([^"]+)"' -- $toolchain)
        test (count $jv) -eq 3; and set toolchain (string replace openjdk OpenJDK -- $jv[2])" "$jv[3]
        echo (set_color brblack)"\$ "(string join ' ' -- (string escape -- $cmd))(set_color normal) >&2
        runstat measure --out $_flag_stats --toolchain $toolchain --flags=(string join ' ' -- $flags) -- $cmd
        set st $status
    else
        __javax_do $cmd
        set st $status
    end
    if test $profile = prof; and test $dry -eq 0; and test -f build/prof/$name.jfr
        __javax_do jfr summary build/prof/$name.jfr
    end
    functions -e __javax_do
    return $st
end
