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
    check pyx_723_uses_uv string match -q '*uv sync*--script*' -- "$out"
end
function case_pyx_723_measures_python
    set -l d (tmpwork); cd $d
    set -l s (mktemp)
    set -l out (pyx --stats $s dev script723.py 2>/dev/null)
    set -l prog (jqget $s '.run.argv[0]')
    check pyx_723_measures_python string match -q '*/bin/python*' -- $prog
    and check pyx_723_runs_with_dev_flags test (jqget $s '.run.argv[1]') = -X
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

# ---- jsx
function case_jsx_dev_js
    set -l d (tmpwork); cd $d
    set -l out (jsx dev hello.js -- x 2>/dev/null)
    check jsx_dev_js string match -q "*hello from JS*'x'*" -- "$out"
end
function case_jsx_dev_ts
    set -l d (tmpwork); cd $d
    set -l out (jsx dev hello.ts 2>/dev/null)
    check jsx_dev_ts string match -q '*hello from TS*' -- "$out"
end
function case_jsx_runtime_bun
    set -l d (tmpwork); cd $d
    set -l out (jsx -R bun fast hello.ts 2>&1)
    check jsx_runtime_bun string match -q '*bun run*hello from TS*' -- "$out"
end
function case_jsx_throw_nonzero
    set -l d (tmpwork); cd $d
    jsx dev throws.mjs >/dev/null 2>&1
    check jsx_throw_nonzero test $status -ne 0
end
function case_jsx_stats
    set -l d (tmpwork); cd $d
    set -l s (mktemp)
    jsx --stats $s dev hello.js >/dev/null 2>&1
    check jsx_stats test (jqget $s .run.exit_code) = 0 -a (string sub -l 5 -- (jqget $s .build.toolchain)) = "Node "
end
function case_jsx_prof_writes_cpuprofile
    set -l d (tmpwork); cd $d
    jsx prof hello.js >/dev/null 2>&1
    set -l files build/prof/*.cpuprofile
    check jsx_prof_writes_cpuprofile test (count $files) -ge 1
end

# ---- gox
function case_gox_dev
    set -l d (tmpwork); cd $d
    set -l out (gox dev hello.go -- a 2>/dev/null)
    check gox_dev string match -q '*hello from Go*a*' -- "$out"
end
function case_gox_race_detected
    set -l d (tmpwork); cd $d
    set -l out (gox dev race.go 2>&1)
    set -l st $status
    set -l races (string match '*DATA RACE*' -- $out | count)
    check gox_race_detected test $st -eq 66 -a $races -ge 1
end
function case_gox_fast_binary_exists
    set -l d (tmpwork); cd $d
    gox fast hello.go >/dev/null 2>&1
    check gox_fast_binary_exists test -x build/fast/hello
end
function case_gox_stats
    set -l d (tmpwork); cd $d
    set -l s (mktemp)
    gox --stats $s fast hello.go >/dev/null 2>&1
    check gox_stats test (jqget $s .run.exit_code) = 0 -a (jqnum $s .build.binary_b) -gt 0 -a (jqnum $s .build.time_ns) -gt 0
end
function case_gox_lint
    set -l d (tmpwork); cd $d
    gox lint hello.go >/dev/null 2>&1
    check gox_lint test $status -eq 0
end
function case_gox_test
    set -l d (tmpwork); cd $d
    set -l out (gox test hello_test.go 2>&1)
    check gox_test string match -q '*ok*' -- "$out"
end

# ---- javax
function case_javax_dev
    set -l d (tmpwork); cd $d
    set -l out (javax dev Hello.java -- a b 2>/dev/null)
    check javax_dev string match -q '*hello from Java a,b*' -- "$out"
end
function case_javax_fast_no_asserts
    set -l d (tmpwork); cd $d
    javax fast Assert.java >/dev/null 2>&1; set -l fast $status
    javax dev Assert.java >/dev/null 2>&1; set -l dev $status
    check javax_fast_no_asserts test $fast -eq 0 -a $dev -eq 1
end
function case_javax_lint_fails_on_warning
    set -l d (tmpwork); cd $d
    javax lint Warn.java >/dev/null 2>&1; set -l warn $status
    javax lint Hello.java >/dev/null 2>&1; set -l clean $status
    check javax_lint_fails_on_warning test $warn -ne 0 -a $clean -eq 0
end
function case_javax_stats
    set -l d (tmpwork); cd $d
    set -l s (mktemp)
    javax --stats $s dev Hello.java >/dev/null 2>&1
    check javax_stats test (jqget $s .run.exit_code) = 0 -a (string match -q '*27*' -- (jqget $s .build.toolchain); and echo y; or echo n) = y
end

# ---- review fixes
function case_jsx_fast_no_bogus_flags
    set -l d (tmpwork); cd $d
    set -l s (mktemp)
    jsx --stats $s fast hello.js >/dev/null 2>&1
    check jsx_fast_no_bogus_flags test (jqget $s .build.flags) = null -a (jqget $s .run.exit_code) = 0
end
function case_javax_fast_no_bogus_flags
    set -l d (tmpwork); cd $d
    set -l s (mktemp)
    javax --stats $s fast Hello.java >/dev/null 2>&1
    check javax_fast_no_bogus_flags test (jqget $s .build.flags) = null
end
function case_javax_toolchain_readable
    set -l d (tmpwork); cd $d
    set -l s (mktemp)
    javax --stats $s fast Hello.java >/dev/null 2>&1
    check javax_toolchain_readable string match -qr '^OpenJDK 27' -- (jqget $s .build.toolchain)
end

# ---- pyx always goes through uv
function case_pyx_uses_uv_python
    set -l d (tmpwork); cd $d
    set -l s (mktemp)
    pyx --stats $s dev hello.py >/dev/null 2>&1
    set -l want (uv python find 2>/dev/null)
    check pyx_uses_uv_python test (jqget $s '.run.argv[0]') = "$want"
    check pyx_toolchain_says_uv string match -q '*uv*' -- (jqget $s .build.toolchain)
end
function case_pyx_test_uses_uv
    set -l d (tmpwork); cd $d
    set -l out (pyx -n test hello.py 2>&1)
    check pyx_test_uses_uv string match -q '*uv run*--with pytest*' -- "$out"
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
