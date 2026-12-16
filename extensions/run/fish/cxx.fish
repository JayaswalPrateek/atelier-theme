# cxx: build (and optionally run) C++ with a flag profile tuned for one job.
#
#   cxx [options] PROFILE FILE... [-- PROGRAM ARGS...]
#
# Profiles
#   dev      everyday debugging: -O0, full debug info, all warnings, checked std library,
#            uninitialized locals filled with a 0xAA pattern so they fail loudly
#   san      dev + AddressSanitizer + UndefinedBehaviorSanitizer, stop at the first error
#   tsan     ThreadSanitizer, for data races (clang only; can't combine with san)
#   leak     dev build run under macOS `leaks` (LeakSanitizer doesn't work on macOS);
#            on Linux: LeakSanitizer
#   release  -O2, tuned for this CPU, LTO, cheap hardening kept on (bounds checks, fortify, stack protector)
#   fast     -O3, tuned for this CPU, LTO, no hardening: maximum speed
#   prof     fast + debug info + frame pointers + .dSYM, for Instruments / xctrace / samply
#   pgo      profile-guided -O3: builds instrumented, runs it once (args and stdin pass through), rebuilds
#   cov      line/branch coverage: runs once, prints a report, writes HTML
#   lint     clang-tidy + the clang static analyzer, no binary
#
# Options
#   -c, --compiler llvm|apple|gcc   default llvm (Homebrew clang); apple = Xcode clang; gcc = newest g++-N
#   -o, --out PATH                  binary path (default build/PROFILE/NAME)
#   -r, --run                       run after building (always on for leak, pgo, cov)
#   -x, --extra FLAG                extra compiler flag, repeatable: -x -ffast-math, -x -std=c++23
#   -n, --dry-run                   print the commands, don't run them
#   --stats FILE                    with -r: time the build, run under `runstat measure`, write the
#                                   metrics JSON to FILE (dev san tsan release fast prof)
#
# Examples
#   cxx -r dev a.cpp                     cxx -r san a.cpp < in.txt
#   cxx release a.cpp b.cpp -o app       cxx pgo a.cpp -- --size 1000 < train.txt
#   cxx -c gcc -r dev a.cpp              cxx lint a.cpp
function cxx --description 'Build/run C++ with a flag profile: dev san tsan leak release fast prof pgo cov lint'
    # Everything after the first `--` belongs to the program, not to cxx.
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

    argparse 'c/compiler=' 'o/out=' r/run 'x/extra=+' n/dry-run h/help 'stats=' -- $pre
    or return 2

    if set -q _flag_help; or test (count $argv) -lt 1
        sed -n '1,/^function/p' (status filename) | string match -rv '^function' | string replace -r '^# ?' ''
        return 0
    end

    set -l profile $argv[1]
    set -l files $argv[2..]
    if not contains -- $profile dev san tsan leak release fast prof pgo cov lint
        echo "cxx: unknown profile '$profile' (dev san tsan leak release fast prof pgo cov lint)" >&2
        return 2
    end
    if test (count $files) -eq 0
        echo "cxx: no source files" >&2
        return 2
    end

    # ---- compiler and matching LLVM tools
    set -l llvm /opt/homebrew/opt/llvm/bin
    set -l family clang
    set -l cc
    set -l profdata
    set -l llvmcov
    switch (set -q _flag_compiler; and echo $_flag_compiler; or echo llvm)
        case llvm clang
            set cc $llvm/clang++
            set profdata $llvm/llvm-profdata
            set llvmcov $llvm/llvm-cov
        case apple
            set cc /usr/bin/clang++
            set profdata xcrun llvm-profdata
            set llvmcov xcrun llvm-cov
        case gcc
            set family gcc
            set cc (path filter -x /opt/homebrew/bin/g++-* | string match -r '.*/g\+\+-\d+$' | sort -t- -k2 -n | tail -1)
            if test -z "$cc"
                echo "cxx: no Homebrew g++-N found" >&2
                return 1
            end
        case '*'
            echo "cxx: compiler must be llvm, apple or gcc" >&2
            return 2
    end
    # Also runs in the `linux` container machine (see lx). What differs there is under $linux.
    set -l linux
    test (uname) = Linux; and set linux 1
    if test -n "$linux"; and test "$_flag_compiler" = apple
        echo "cxx: no Apple clang on Linux; use llvm or gcc" >&2
        return 2
    end
    if test $family = gcc; and contains -- $profile tsan pgo cov
        echo "cxx: '$profile' needs clang (GCC's ThreadSanitizer and profiling runtimes don't work on macOS)" >&2
        return 2
    end

    # ---- warnings: everything useful that -Wall -Wextra leaves out
    set -l warn -Wall -Wextra -Wpedantic -Wshadow -Wconversion -Wsign-conversion \
        -Wdouble-promotion -Wnull-dereference -Wformat=2 -Wimplicit-fallthrough \
        -Wold-style-cast -Wnon-virtual-dtor -Woverloaded-virtual -Wcast-qual -Wundef \
        -Wextra-semi -Wzero-as-null-pointer-constant
    if test $family = clang
        set -a warn -Wthread-safety -Wunreachable-code-aggressive -Wcomma -Wloop-analysis -Wshift-sign-overflow
    else
        set -a warn -Wduplicated-cond -Wduplicated-branches -Wlogical-op -Wuseless-cast -Wcast-align=strict
    end
    set -l base -std=c++26 -fdiagnostics-color=always $warn

    # ---- per-profile pieces
    set -l debug -O0 -fno-omit-frame-pointer -ftrivial-auto-var-init=pattern
    set -l stdcheck_debug -D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_DEBUG
    set -l stdcheck_fast -D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_FAST
    set -l lto -flto=thin
    if test $family = clang
        set -a debug -g3
    else
        # -g3 is cut to -g2 by the macOS linker anyway. _GLIBCXX_DEBUG changes the ABI of
        # std containers: fine for a program built from source, not for prebuilt C++ libs.
        set -a debug -g
        set stdcheck_debug -D_GLIBCXX_DEBUG -D_GLIBCXX_DEBUG_PEDANTIC
        set stdcheck_fast -D_GLIBCXX_ASSERTIONS
        set lto -flto=auto
    end
    if test -n "$linux"; and test $family = clang
        # clang uses GCC's standard library there, and thin LTO needs LLVM's linker
        set stdcheck_debug -D_GLIBCXX_DEBUG -D_GLIBCXX_DEBUG_PEDANTIC
        set stdcheck_fast -D_GLIBCXX_ASSERTIONS
        set -a lto -fuse-ld=lld
    end
    set -l speed -DNDEBUG -mcpu=native $lto
    set -l harden -D_FORTIFY_SOURCE=3 -fstack-protector-strong -ftrivial-auto-var-init=zero $stdcheck_fast

    set -l flags
    switch $profile
        case dev leak
            set flags $debug $stdcheck_debug
            test -n "$linux"; and test $profile = leak; and set -a flags -fsanitize=leak
        case san
            set flags $debug $stdcheck_debug -fsanitize=address,undefined -fno-sanitize-recover=all
            test $family = clang; and set -a flags -fsanitize=float-divide-by-zero
        case tsan
            set flags -O1 -g -fno-omit-frame-pointer -fsanitize=thread
        case release
            set flags -O2 $speed $harden
        case fast
            set flags -O3 $speed
        case prof
            set flags -O3 $speed -g -fno-omit-frame-pointer -mno-omit-leaf-frame-pointer
        case pgo
            set flags -O3 $speed
        case cov
            set flags -O0 -g -fprofile-instr-generate -fcoverage-mapping
        case lint
            set flags $stdcheck_debug
    end
    set -a flags $_flag_extra

    # ---- output
    set -l name (path change-extension '' (path basename $files[1]))
    set -l dir build/$profile
    set -l out $dir/$name
    set -q _flag_out; and set out $_flag_out
    # LTO puts debug info in a temp object that's deleted after linking; keep it so dsymutil
    # can build a .dSYM and profilers can symbolize.
    if test $profile = prof; and test $family = clang; and test -z "$linux"
        set -a flags -Wl,-object_path_lto,$out.lto
    end

    # Sanitizer runtime defaults; your own ASAN_OPTIONS/UBSAN_OPTIONS still win.
    # detect_leaks is left out on purpose: on macOS it aborts (Apple clang) or hangs (GCC).
    set -l asan detect_stack_use_after_return=1:check_initialization_order=1:strict_init_order=1:strict_string_checks=1
    set -l ubsan print_stacktrace=1:halt_on_error=1
    set -q ASAN_OPTIONS; and set asan $asan:$ASAN_OPTIONS
    set -q UBSAN_OPTIONS; and set ubsan $ubsan:$UBSAN_OPTIONS
    set -l runenv ASAN_OPTIONS=$asan UBSAN_OPTIONS=$ubsan TSAN_OPTIONS=halt_on_error=1:second_deadlock_stack=1

    set -l dry (set -q _flag_dry_run; and echo 1; or echo 0)
    function __cxx_do --no-scope-shadowing
        echo (set_color brblack)"\$ "(string join ' ' -- (string escape -- $argv))(set_color normal) >&2
        test $dry -eq 1; and return 0
        $argv
    end

    if test $profile = lint
        set -l tidy $llvm/clang-tidy
        set -l checks '-*,bugprone-*,cert-*,clang-analyzer-*,concurrency-*,cppcoreguidelines-*,misc-*,modernize-*,performance-*,portability-*,readability-*,-modernize-use-trailing-return-type,-readability-identifier-length,-readability-magic-numbers,-cppcoreguidelines-avoid-magic-numbers,-misc-include-cleaner,-cppcoreguidelines-pro-bounds-avoid-unchecked-container-access,-cppcoreguidelines-pro-type-vararg,-readability-named-parameter'
        # A .clang-tidy file next to the sources (or above) replaces these defaults.
        set -l cfg (path resolve (path dirname $files[1]))
        set -l use_cfg 0
        while test "$cfg" != /
            test -f $cfg/.clang-tidy; and set use_cfg 1; and break
            set cfg (path dirname $cfg)
        end
        set -l status_all 0
        if test $use_cfg -eq 1
            __cxx_do $tidy --quiet $files -- $base $flags; or set status_all 1
        else
            __cxx_do $tidy --quiet --checks=$checks $files -- $base $flags; or set status_all 1
        end
        __cxx_do $llvm/clang++ --analyze -Xclang -analyzer-output=text $base $flags $files -o /dev/null; or set status_all 1
        functions -e __cxx_do
        return $status_all
    end

    test $dry -eq 1; or mkdir -p (path dirname $out)

    if test $profile = pgo
        set -l raw $dir/profraw
        set -l data $dir/$name.profdata
        test $dry -eq 1; or rm -rf $raw
        __cxx_do $cc $base $flags -fprofile-generate=$raw $files -o $out-instrumented; or begin; functions -e __cxx_do; return 1; end
        echo (set_color yellow)"cxx: training run"(set_color normal) >&2
        __cxx_do $out-instrumented $runargs; or begin; functions -e __cxx_do; return 1; end
        __cxx_do $profdata merge -o $data $raw; or begin; functions -e __cxx_do; return 1; end
        __cxx_do $cc $base $flags -fprofile-use=$data -Wno-backend-plugin $files -o $out
        set -l st $status
        functions -e __cxx_do
        test $st -eq 0; and echo (set_color green)"cxx: built $out"(set_color normal) >&2
        return $st
    end

    # --stats: time the build and hand the run to runstat, which writes the metrics JSON.
    set -l stats
    set -l build_ns 0
    set -l toolchain
    if set -q _flag_stats; and test $dry -eq 0; and command -q runstat
        set stats $_flag_stats
        set toolchain ($cc --version 2>/dev/null)[1]
    end
    function __cxx_run --no-scope-shadowing
        # Runs the program (argv), measured when --stats is on. Prints it like __cxx_do does.
        if test -z "$stats"
            __cxx_do $argv
            return
        end
        echo (set_color brblack)"\$ "(string join ' ' -- (string escape -- $out $runargs))(set_color normal) >&2
        runstat measure --out $stats --build-ns $build_ns --binary $out --toolchain $toolchain \
            --flags (string join ' ' -- $flags) -- $argv
    end

    set -l t0 (test -n "$stats"; and runstat now)
    __cxx_do $cc $base $flags $files -o $out
    or begin
        test -n "$stats"; and runstat build-failed --out $stats --build-ns (math (runstat now) - $t0) --toolchain $toolchain
        functions -e __cxx_do __cxx_run
        return 1
    end
    test -n "$stats"; and set build_ns (math (runstat now) - $t0)

    set -l st 0
    switch $profile
        case prof
            if test -n "$linux" # debug info is inside the binary
                test $dry -eq 1; or echo (set_color green)"cxx: built $out"(set_color normal) >&2
            else
                __cxx_do dsymutil $out
                set st $status
                test $dry -eq 1; or echo (set_color green)"cxx: built $out with $out.dSYM"(set_color normal) >&2
            end
            if set -q _flag_run
                __cxx_run $out $runargs
                set st $status
            end
        case leak
            if test -n "$linux"
                __cxx_do $out $runargs
            else
                __cxx_do env MallocStackLogging=1 leaks --atExit -- $out $runargs
            end
            set st $status
        case cov
            set -l raw $dir/$name.profraw
            set -l data $dir/$name.profdata
            __cxx_do env LLVM_PROFILE_FILE=$raw $out $runargs
            set st $status
            __cxx_do $profdata merge -o $data $raw
            and __cxx_do $llvmcov report $out -instr-profile=$data $files
            and __cxx_do $llvmcov show $out -instr-profile=$data -format=html -output-dir=$dir/html $files
            and echo (set_color green)"cxx: HTML report in $dir/html/index.html"(set_color normal) >&2
        case '*'
            if set -q _flag_run
                if contains -- $profile san tsan
                    __cxx_run env $runenv $out $runargs
                else
                    __cxx_run $out $runargs
                end
                set st $status
            else
                test $dry -eq 1; or echo (set_color green)"cxx: built $out"(set_color normal) >&2
            end
    end
    functions -e __cxx_do __cxx_run
    return $st
end
