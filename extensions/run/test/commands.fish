#!/usr/bin/env fish
# Tests for the per-language run commands (cxx pyx jsx gox javax).
#   fish test/commands.fish [PREFIX]   run cases whose name starts with PREFIX (default: all)
set -g here (path resolve (status dirname))
set -g fx $here/fixtures
set -g failed 0
set -g ran 0

function check --argument-names name
    set -e argv[1]
    if $argv
        echo (set_color green)"  ok  "(set_color normal)$name
    else
        echo (set_color red)"  FAIL "(set_color normal)$name
        set -g failed (math $failed + 1)
    end
end

function jqget --argument-names file expr
    set -l v (jq -r $expr $file 2>/dev/null)
    test -n "$v"; and echo $v; or echo missing
end

function jqnum --argument-names file expr
    set -l v (jq -r $expr $file 2>/dev/null)
    string match -qr '^[0-9]+$' -- "$v"; and echo $v; or echo 0
end

function tmpwork
    set -l d (mktemp -d)
    cp -R $fx/. $d/
    echo $d
end

# ---- cxx
function case_cxx_stats_dev
    set -l d (tmpwork); cd $d
    set -l s (mktemp)
    cxx --stats $s -r dev hello.cpp >/dev/null 2>&1
    check cxx_stats_dev test (jqnum $s .build.time_ns) -gt 0 -a (jqget $s .run.exit_code) = 0 -a (jqnum $s .build.binary_b) -gt 0
end
function case_cxx_stats_bad
    set -l d (tmpwork); cd $d
    set -l s (mktemp)
    cxx --stats $s -r dev bad.cpp >/dev/null 2>&1
    check cxx_stats_bad test (jqget $s .build.failed) = true
end
function case_cxx_no_stats_unchanged
    set -l d (tmpwork); cd $d
    cxx -n -r dev hello.cpp > out.txt 2>&1
    check cxx_no_stats_unchanged cmp -s out.txt $fx/cxx-dryrun.before
end
function case_cxx_stats_with_spaces
    set -l d (tmpwork); mkdir -p "$d/my dir"; cp $fx/hello.cpp "$d/my dir/it's.cpp"; cd "$d/my dir"
    set -l s (mktemp)
    cxx --stats $s -r dev "it's.cpp" >/dev/null 2>&1
    check cxx_stats_with_spaces test (jqget $s .run.exit_code) = 0
end
function case_cxx_reads_stdin
    set -l d (tmpwork); cd $d
    set -l s (mktemp)
    echo 5 | cxx --stats $s -r dev reads.cpp >/dev/null 2>&1
    check cxx_reads_stdin test (jqget $s .run.exit_code) = 0
end

# ---- pyx
function case_pyx_dev
    set -l d (tmpwork); cd $d
    set -l out (pyx dev hello.py 2>/dev/null)
    check pyx_dev string match -q '*hello from Python*' -- "$out"
end
function case_pyx_fast_strips_asserts
    set -l d (tmpwork); cd $d
    pyx fast asserts.py >/dev/null 2>&1; set -l fast $status
    pyx dev asserts.py >/dev/null 2>&1; set -l dev $status
    check pyx_fast_strips_asserts test $fast -eq 0 -a $dev -eq 1
end
function case_pyx_723_uses_uv
    set -l d (tmpwork); cd $d
    set -l out (pyx -n dev script723.py 2>&1)
    check pyx_723_uses_uv string match -q '*uv run*--script*' -- "$out"
end
function case_pyx_stats
    set -l d (tmpwork); cd $d
    set -l s (mktemp)
    pyx --stats $s dev hello.py >/dev/null 2>&1
    check pyx_stats test (jqget $s .run.exit_code) = 0 -a (string sub -l 10 -- (jqget $s .build.toolchain)) = "Python 3.1"
end
function case_pyx_args
    set -l d (tmpwork); cd $d
    set -l out (pyx dev hello.py -- a b 2>/dev/null)
    check pyx_args string match -q "*['a', 'b']*" -- "$out"
end
function case_pyx_help
    set -l out (pyx -h 2>&1)
    check pyx_help string match -q 'pyx:*' -- "$out[1]"
end

set -l prefix $argv[1]
for f in (functions -a | string match -r '^case_.*' | sort)
    set -l name (string replace case_ '' $f)
    if test -z "$prefix"; or string match -q "$prefix*" $name
        set ran (math $ran + 1)
        $f
    end
end
echo
if test $failed -gt 0
    echo (set_color red)"$failed of $ran failed"(set_color normal)
    exit 1
end
echo (set_color green)"all $ran passed"(set_color normal)
