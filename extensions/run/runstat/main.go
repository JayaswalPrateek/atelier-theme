// Command runstat measures one program run and renders an execution report.
//
//	runstat measure --out FILE [--build-ns N] [--binary PATH] [--toolchain S] [--flags S] -- PROG ARGS...
//	runstat build-failed --out FILE [--build-ns N] [--toolchain S]
//	runstat report [FILE] --source PATH --profile NAME
//	runstat now                       print a nanosecond timestamp (for timing build steps)
//	runstat wait-enter                quiet "enter to close" prompt; other keys are ignored
//	runstat -- PROG ARGS...           measure and report in one go
package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"time"

	"charm.land/lipgloss/v2"
	"golang.org/x/sys/unix"

	"github.com/JayaswalPrateek/atelier-theme/extensions/run/runstat/history"
	"github.com/JayaswalPrateek/atelier-theme/extensions/run/runstat/measure"
	"github.com/JayaswalPrateek/atelier-theme/extensions/run/runstat/report"
)

const sampleEvery = 25 * time.Millisecond

func main() {
	os.Exit(run(os.Args[1:], lipgloss.Writer))
}

func usage(w io.Writer) int {
	fmt.Fprintln(w, "usage: runstat measure|build-failed|report|now|wait-enter ... (see source header), or runstat -- PROG ARGS...")
	return 2
}

func run(args []string, stdout io.Writer) int {
	if len(args) == 0 {
		return usage(os.Stderr)
	}
	switch args[0] {
	case "measure":
		return cmdMeasure(args[1:])
	case "build-failed":
		return cmdBuildFailed(args[1:])
	case "report":
		return cmdReport(args[1:], stdout)
	case "wait-enter":
		return cmdWaitEnter(stdout)
	case "now":
		fmt.Fprintln(stdout, time.Now().UnixNano())
		return 0
	case "--":
		return cmdAdhoc(args[1:], stdout)
	default:
		return usage(os.Stderr)
	}
}

type buildFlags struct {
	out, binary, toolchain, flags string
	buildNs                       int64
}

func parseBuild(name string, args []string) (*buildFlags, []string, error) {
	fs := flag.NewFlagSet(name, flag.ContinueOnError)
	b := &buildFlags{}
	fs.StringVar(&b.out, "out", "", "write the record JSON here")
	fs.Int64Var(&b.buildNs, "build-ns", 0, "build time in ns")
	fs.StringVar(&b.binary, "binary", "", "built binary (its size is recorded)")
	fs.StringVar(&b.toolchain, "toolchain", "", "compiler or interpreter and version")
	fs.StringVar(&b.flags, "flags", "", "key flags of the profile")
	if err := fs.Parse(args); err != nil {
		return nil, nil, err
	}
	if b.out == "" {
		return nil, nil, errors.New("--out is required")
	}
	return b, fs.Args(), nil
}

func (b *buildFlags) build(failed bool) *history.Build {
	if b.buildNs == 0 && b.binary == "" && b.toolchain == "" && b.flags == "" && !failed {
		return nil
	}
	bd := &history.Build{TimeNs: b.buildNs, Toolchain: b.toolchain, Flags: b.flags, Failed: failed}
	if b.binary != "" {
		if st, err := os.Stat(b.binary); err == nil {
			bd.BinaryB = st.Size()
		}
	}
	return bd
}

func writeJSON(path string, v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return os.WriteFile(path, data, 0o644)
}

func cmdMeasure(args []string) int {
	b, argv, err := parseBuild("measure", args)
	if err != nil {
		fmt.Fprintln(os.Stderr, "runstat measure:", err)
		return 2
	}
	if len(argv) == 0 {
		fmt.Fprintln(os.Stderr, "runstat measure: no program after --")
		return 2
	}
	res, err := measure.Run(argv, sampleEvery)
	if err != nil {
		fmt.Fprintln(os.Stderr, "runstat:", err)
		return 127
	}
	if err := writeJSON(b.out, history.Record{Build: b.build(false), Run: &res}); err != nil {
		fmt.Fprintln(os.Stderr, "runstat:", err)
	}
	return res.ExitCode
}

func cmdBuildFailed(args []string) int {
	b, _, err := parseBuild("build-failed", args)
	if err != nil {
		fmt.Fprintln(os.Stderr, "runstat build-failed:", err)
		return 2
	}
	if err := writeJSON(b.out, history.Record{Build: b.build(true)}); err != nil {
		fmt.Fprintln(os.Stderr, "runstat:", err)
		return 1
	}
	return 0
}

func cmdReport(args []string, stdout io.Writer) int {
	file := ""
	if len(args) > 0 && len(args[0]) > 0 && args[0][0] != '-' {
		file, args = args[0], args[1:]
	}
	fs := flag.NewFlagSet("report", flag.ContinueOnError)
	source := fs.String("source", "", "source file that was run")
	profile := fs.String("profile", "adhoc", "profile name")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	if *source == "" {
		fmt.Fprintln(os.Stderr, "runstat report: --source is required")
		return 2
	}

	var rec history.Record
	data, err := os.ReadFile(file)
	if err != nil || len(data) == 0 || json.Unmarshal(data, &rec) != nil || (rec.Run == nil && rec.Build == nil) {
		rec = history.Record{Build: &history.Build{Failed: true}}
	}
	if abs, err := filepath.Abs(*source); err == nil {
		rec.Source = abs
	} else {
		rec.Source = *source
	}
	rec.Profile = *profile
	rec.Time = time.Now()
	if src, err := os.ReadFile(rec.Source); err == nil {
		sum := sha256.Sum256(src)
		rec.SHA256 = hex.EncodeToString(sum[:])
	}

	dir := history.Dir()
	hist, _ := history.Load(dir, rec.Source, rec.Profile)
	var other *history.Record
	if sib := sibling(rec.Profile); sib != "" {
		oh, _ := history.Load(dir, rec.Source, sib)
		for i := len(oh) - 1; i >= 0; i-- {
			if oh[i].Run != nil && oh[i].Run.ExitCode == 0 && oh[i].SHA256 == rec.SHA256 {
				other = &oh[i]
				break
			}
		}
	}
	fmt.Fprint(stdout, report.Render(rec, hist, other, termWidth()))
	if rec.Run != nil {
		if err := history.Append(dir, rec); err != nil {
			fmt.Fprintln(os.Stderr, "runstat: history:", err)
		}
	}
	return 0
}

func sibling(p string) string {
	switch p {
	case "dev":
		return "fast"
	case "fast":
		return "dev"
	}
	return ""
}

func termWidth() int {
	if c, err := strconv.Atoi(os.Getenv("COLUMNS")); err == nil && c > 0 {
		return c
	}
	for _, fd := range []int{1, 2, 0} {
		if ws, err := unix.IoctlGetWinsize(fd, unix.TIOCGWINSZ); err == nil && ws.Col > 0 {
			return int(ws.Col)
		}
	}
	return 100
}

func cmdAdhoc(argv []string, stdout io.Writer) int {
	if len(argv) == 0 {
		return usage(os.Stderr)
	}
	f, err := os.CreateTemp("", "runstat-*.json")
	if err != nil {
		fmt.Fprintln(os.Stderr, "runstat:", err)
		return 1
	}
	f.Close()
	defer os.Remove(f.Name())
	code := cmdMeasure(append([]string{"--out", f.Name(), "--"}, argv...))
	source := argv[0]
	if p, err := exec.LookPath(source); err == nil {
		source = p
	}
	cmdReport([]string{f.Name(), "--source", source, "--profile", "adhoc"}, stdout)
	return code
}
