# pyx: run a Python file with a profile tuned for one job.
#
#   pyx [options] PROFILE FILE [-- PROGRAM ARGS...]
#
# Profiles
#   dev    development mode (-X dev): asyncio debug, faulthandler, extra runtime checks,
#          unclosed files/sockets (ResourceWarning) raised as errors
#   fast   -O: asserts and `if __debug__:` blocks stripped
#   prof   run under cProfile, sorted by cumulative time
#   lint   ruff check + pyright
#   test   pytest on the file (uv run --with pytest)
#
# Options
#   -p, --python REQUEST  Python for uv to use: a version (3.14) or a path; default is uv's
#                         choice (.python-version, the project's, or the newest installed)
#   -n, --dry-run         print the commands, don't run them
#   --stats FILE          run under `runstat measure` and write the metrics JSON to FILE
#
# The interpreter always comes from uv:
#   - a file with a PEP 723 `# /// script` block: `uv sync --script`, then that script's env
#   - a file inside a uv project (pyproject.toml above it): `uv sync`, then the project's .venv
#   - anything else: `uv python find`
# The interpreter is then run directly, so what runstat measures is Python itself.
#
# Examples
#   pyx dev a.py                pyx fast a.py < in.txt
#   pyx dev a.py -- --size 10   pyx lint a.py
function pyx --description 'Run Python with a profile: dev fast prof lint test'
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

    argparse 'p/python=' n/dry-run h/help 'stats=' -- $pre
    or return 2

    if set -q _flag_help; or test (count $argv) -lt 1
        sed -n '1,/^function/p' (status filename) | string match -rv '^function' | string replace -r '^# ?' ''
        return 0
    end

    set -l profile $argv[1]
    set -l file $argv[2]
    if not contains -- $profile dev fast prof lint test
        echo "pyx: unknown profile '$profile' (dev fast prof lint test)" >&2
        return 2
    end
    if test -z "$file"
        echo "pyx: no source file" >&2
        return 2
    end
    if test (count $argv) -gt 2
        echo "pyx: one file at a time; program arguments go after --" >&2
        return 2
    end

    set -l uvpy
    set -q _flag_python; and set uvpy --python $_flag_python
    set -l dry (set -q _flag_dry_run; and echo 1; or echo 0)

    function __pyx_do --no-scope-shadowing
        echo (set_color brblack)"\$ "(string join ' ' -- (string escape -- $argv))(set_color normal) >&2
        test $dry -eq 1; and return 0
        $argv
    end

    if test $profile = lint
        set -l st 0
        __pyx_do ruff check $file; or set st 1
        __pyx_do pyright $file; or set st 1
        functions -e __pyx_do
        return $st
    end
    if test $profile = test
        __pyx_do uv run --quiet $uvpy --with pytest pytest $file $runargs
        set -l st $status
        functions -e __pyx_do
        return $st
    end

    set -l flags
    switch $profile
        case dev
            set flags -X dev -W error::ResourceWarning
        case fast
            set flags -O
        case prof
            set flags -m cProfile -s cumtime
    end

    # Pick the environment with uv: PEP 723 script, enclosing uv project, or uv's default.
    set -l find uv python find $uvpy
    if test -f $file; and string match -q '# /// script' -- (head -n 20 $file)
        __pyx_do uv sync --quiet $uvpy --script $file
        or begin
            functions -e __pyx_do
            return 1
        end
        set find uv python find $uvpy --script $file
    else
        set -l root (path resolve (path dirname $file))
        while test "$root" != /; and not test -f $root/pyproject.toml
            set root (path dirname $root)
        end
        if test -f $root/pyproject.toml
            __pyx_do uv --directory $root sync --quiet $uvpy
            or begin
                functions -e __pyx_do
                return 1
            end
            set find uv --directory $root python find $uvpy
        end
    end
    set -l py
    if test $dry -eq 1
        echo (set_color brblack)"\$ "(string join ' ' -- (string escape -- $find))(set_color normal) >&2
        set py python
    else
        set py ($find 2>/dev/null)
        or begin
            echo "pyx: uv found no Python interpreter ($find)" >&2
            functions -e __pyx_do
            return 1
        end
    end
    set -l cmd $py $flags $file $runargs

    set -l st
    if set -q _flag_stats; and test $dry -eq 0; and command -q runstat
        set -l toolchain ($py --version 2>&1)[1]" · uv"
        echo (set_color brblack)"\$ "(string join ' ' -- (string escape -- $cmd))(set_color normal) >&2
        runstat measure --out $_flag_stats --toolchain $toolchain --flags=(string join ' ' -- $flags) -- $cmd
        set st $status
    else
        __pyx_do $cmd
        set st $status
    end
    functions -e __pyx_do
    return $st
end
