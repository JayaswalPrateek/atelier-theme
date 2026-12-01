package report

import (
	"flag"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/JayaswalPrateek/atelier-theme/extensions/run/runstat/history"
	"github.com/JayaswalPrateek/atelier-theme/extensions/run/runstat/measure"
)

var update = flag.Bool("update", false, "rewrite golden files")

var t0 = time.Date(2026, 12, 1, 22, 0, 0, 0, time.UTC)

func run(wallMs float64) *measure.Result {
	r := &measure.Result{
		Argv: []string{"build/dev/main"}, WallNs: int64(wallMs * 1e6),
		UserNs: uint64(wallMs * 0.97e6), SysNs: uint64(wallMs * 0.02e6),
		PUserNs: uint64(wallMs * 0.97e6), PSysNs: uint64(wallMs * 0.02e6),
		Instructions: 4_736_552_398, Cycles: 660_263_621,
		PInstructions: 4_736_552_398, PCycles: 660_263_621,
		EnergyNJ: 1_199_422_138, PEnergyNJ: 1_199_422_138,
		PeakFootprintB: 85_852_640, MaxRSSB: 93_650_944,
		MinorFaults: 6326, MajorFaults: 89, Pageins: 46,
		VolCtx: 10, InvolCtx: 37, DiskReadB: 45056,
	}
	for i := 1; i <= 14; i++ {
		r.Samples = append(r.Samples, measure.Sample{
			TNs: int64(i) * 25e6, CPUNs: uint64(i) * 24e6, FootprintB: uint64(i*i) * 400_000,
		})
	}
	return r
}

func current() history.Record {
	return history.Record{
		Time: t0, Source: "/Users/p/Code/main.cpp", Profile: "dev", SHA256: "aaa",
		Build: &history.Build{TimeNs: 912e6, BinaryB: 421_888, Toolchain: "Homebrew clang version 23.1.6", Flags: "-O0 -g3 -D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_DEBUG"},
		Run:   run(372),
	}
}

func past() []history.Record {
	walls := []float64{420, 415, 430, 401, 398, 405, 410, 399, 395, 406}
	var h []history.Record
	for i, w := range walls {
		r := current()
		r.Time = t0.Add(-time.Duration(len(walls)-i) * time.Minute)
		r.Run = run(w)
		h = append(h, r)
	}
	return h
}

func golden(t *testing.T, name, got string) {
	t.Helper()
	plain := ansi.Strip(got)
	path := filepath.Join("testdata", name+".golden")
	if *update {
		os.WriteFile(path, []byte(plain), 0o644)
	}
	want, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("missing golden %s (run with -update)", path)
	}
	if plain != string(want) {
		t.Errorf("%s differs from golden; got:\n%s", name, plain)
	}
}

func checkWidth(t *testing.T, out string, width int) {
	t.Helper()
	for i, line := range strings.Split(out, "\n") {
		if w := lipgloss.Width(line); w > width {
			t.Errorf("line %d is %d wide, limit %d: %q", i, w, width, ansi.Strip(line))
		}
	}
}

func checkNoEmoji(t *testing.T, out string) {
	t.Helper()
	for _, r := range out {
		if r >= 0x1F000 {
			t.Errorf("emoji-range rune %U in output", r)
		}
	}
}

func TestRenderWide(t *testing.T) {
	out := Render(current(), past(), nil, 120)
	golden(t, "dev-120", out)
	checkWidth(t, out, 120)
	checkNoEmoji(t, out)
}

func TestRenderNarrow(t *testing.T) {
	out := Render(current(), past(), nil, 80)
	golden(t, "dev-80", out)
	checkWidth(t, out, 80)
	checkNoEmoji(t, out)
}

func TestRenderCrash(t *testing.T) {
	c := current()
	c.Run.Signal, c.Run.ExitCode = "SIGSEGV", 139
	out := ansi.Strip(Render(c, past(), nil, 100))
	if !strings.Contains(out, "SIGSEGV") || !strings.Contains(out, glyphFail) {
		t.Errorf("crash header missing:\n%s", out)
	}
}

func TestRenderBuildFailed(t *testing.T) {
	c := current()
	c.Build.Failed, c.Run = true, nil
	out := ansi.Strip(Render(c, past(), nil, 100))
	if !strings.Contains(out, "build failed") {
		t.Errorf("no 'build failed':\n%s", out)
	}
	if strings.Contains(out, "ipc") || strings.Contains(out, "energy") {
		t.Errorf("metric rows shown for a failed build:\n%s", out)
	}
}

func TestRenderTinyRun(t *testing.T) {
	c := current()
	c.Run = &measure.Result{WallNs: 400_000, ExitCode: 0}
	out := ansi.Strip(Render(c, nil, nil, 100))
	for _, bad := range []string{"NaN", "Inf", "GHz", "ipc"} {
		if strings.Contains(out, bad) {
			t.Errorf("tiny run shows %q:\n%s", bad, out)
		}
	}
	checkWidth(t, out, 100)
}

func TestRenderNoHistory(t *testing.T) {
	out := ansi.Strip(Render(current(), nil, nil, 100))
	if !strings.Contains(out, "first run") {
		t.Errorf("no 'first run':\n%s", out)
	}
	if strings.Contains(out, "%") && strings.Contains(out, "vs last") {
		t.Errorf("delta block on first run:\n%s", out)
	}
}

func TestRenderFastVsDev(t *testing.T) {
	other := current()
	other.Profile = "fast"
	other.Run = run(80)
	other.Run.EnergyNJ = 250_000_000
	out := ansi.Strip(Render(current(), past(), &other, 100))
	if !strings.Contains(out, "×") || !(strings.Contains(out, "faster") || strings.Contains(out, "slower")) {
		t.Errorf("no fast-vs-dev line:\n%s", out)
	}
}

func TestGoldensClean(t *testing.T) {
	files, _ := filepath.Glob("testdata/*.golden")
	if len(files) == 0 {
		t.Skip("no goldens yet")
	}
	for _, f := range files {
		b, _ := os.ReadFile(f)
		checkNoEmoji(t, string(b))
	}
}

func TestRenderNoTruncatedValuesAt100(t *testing.T) {
	out := ansi.Strip(Render(current(), past(), nil, 100))
	for _, line := range strings.Split(out, "\n") {
		if strings.Contains(line, "…") && !strings.Contains(line, "flags") {
			t.Errorf("truncated value at width 100: %q", line)
		}
	}
}

func TestCrashedRunIsNotABaseline(t *testing.T) {
	h := past()
	crashed := current()
	crashed.Run = run(50) // 50 ms then segfault
	crashed.Run.Signal, crashed.Run.ExitCode = "SIGSEGV", 139
	h = append(h, crashed)
	out := ansi.Strip(Render(current(), h, nil, 100))
	if strings.Contains(out, "+644%") || strings.Contains(out, "+644") {
		t.Errorf("delta computed against a crashed run:\n%s", out)
	}
	if !strings.Contains(out, "−8.4%") {
		t.Errorf("expected delta vs last clean run (−8.4%%):\n%s", out)
	}
}

func TestNoDeltasForCrashedCurrent(t *testing.T) {
	c := current()
	c.Run.Signal, c.Run.ExitCode = "SIGSEGV", 139
	out := ansi.Strip(Render(c, past(), nil, 100))
	if strings.Contains(out, "−8.4%") || strings.Contains(out, "≈") {
		t.Errorf("deltas shown for a crashed run:\n%s", out)
	}
}

func TestNoRedundancy(t *testing.T) {
	other := current()
	other.Profile = "fast"
	other.Run = run(80)
	out := ansi.Strip(Render(current(), past(), &other, 100))
	if n := strings.Count(out, "23.1.6"); n != 1 {
		t.Errorf("toolchain version shown %d times, want once:\n%s", n, out)
	}
	if strings.Contains(out, "flags") || strings.Contains(out, "-O0") {
		t.Errorf("compiler flags repeated in the report:\n%s", out)
	}
	if strings.Contains(out, glyphRocket) {
		t.Errorf("rocket glyph in the footer:\n%s", out)
	}
	if !strings.Contains(out, "412 KiB") {
		t.Errorf("binary size missing:\n%s", out)
	}
}
