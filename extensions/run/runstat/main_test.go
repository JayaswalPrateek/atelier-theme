package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/JayaswalPrateek/atelier-theme/extensions/run/runstat/history"
)

func TestReportMissingFile(t *testing.T) {
	state := t.TempDir()
	t.Setenv("XDG_STATE_HOME", state)
	src := filepath.Join(t.TempDir(), "a.cpp")
	os.WriteFile(src, []byte("int main(){}"), 0o644)
	var out bytes.Buffer
	code := run([]string{"report", filepath.Join(t.TempDir(), "nope.json"), "--source", src, "--profile", "dev"}, &out)
	if code != 0 {
		t.Errorf("exit %d", code)
	}
	if !strings.Contains(out.String(), "build failed") {
		t.Errorf("no 'build failed' in:\n%s", out.String())
	}
	if entries, _ := os.ReadDir(filepath.Join(state, "atelier-run")); len(entries) != 0 {
		t.Errorf("history written for a failed build")
	}
}

func TestMeasureThenReport(t *testing.T) {
	state := t.TempDir()
	t.Setenv("XDG_STATE_HOME", state)
	stats := filepath.Join(t.TempDir(), "s.json")
	bin := "/bin/echo"
	var out bytes.Buffer
	if code := run([]string{"measure", "--out", stats, "--build-ns", "1234", "--binary", bin, "--toolchain", "tc 1", "--flags", "-O2", "--", bin, "hi"}, &out); code != 0 {
		t.Fatalf("measure exit %d", code)
	}
	var rec history.Record
	b, _ := os.ReadFile(stats)
	if err := json.Unmarshal(b, &rec); err != nil {
		t.Fatal(err)
	}
	if rec.Build == nil || rec.Build.TimeNs != 1234 || rec.Build.BinaryB == 0 || rec.Build.Flags != "-O2" {
		t.Errorf("build = %+v", rec.Build)
	}
	if rec.Run == nil || rec.Run.ExitCode != 0 {
		t.Fatalf("run = %+v", rec.Run)
	}
	out.Reset()
	if code := run([]string{"report", stats, "--source", bin, "--profile", "dev"}, &out); code != 0 {
		t.Fatalf("report exit %d", code)
	}
	h, _ := history.Load(history.Dir(), bin, "dev")
	if len(h) != 1 || h[0].SHA256 == "" {
		t.Errorf("history = %d records, sha %q", len(h), func() string {
			if len(h) > 0 {
				return h[0].SHA256
			}
			return ""
		}())
	}
}

func TestMeasureExitCode(t *testing.T) {
	stats := filepath.Join(t.TempDir(), "s.json")
	var out bytes.Buffer
	if code := run([]string{"measure", "--out", stats, "--", "sh", "-c", "exit 7"}, &out); code != 7 {
		t.Errorf("exit %d, want 7", code)
	}
}

func TestBuildFailed(t *testing.T) {
	stats := filepath.Join(t.TempDir(), "s.json")
	var out bytes.Buffer
	run([]string{"build-failed", "--out", stats, "--build-ns", "99", "--toolchain", "tc"}, &out)
	var rec history.Record
	b, _ := os.ReadFile(stats)
	json.Unmarshal(b, &rec)
	if rec.Build == nil || !rec.Build.Failed || rec.Run != nil {
		t.Errorf("rec = %+v", rec)
	}
}

func TestNow(t *testing.T) {
	var out bytes.Buffer
	run([]string{"now"}, &out)
	if len(strings.TrimSpace(out.String())) < 18 {
		t.Errorf("now = %q, want ns timestamp", out.String())
	}
}

func TestWaitEnterFromPipe(t *testing.T) {
	pr, pw, _ := os.Pipe()
	pw.WriteString("abc\n")
	pw.Close()
	old := os.Stdin
	os.Stdin = pr
	defer func() { os.Stdin = old }()
	var out bytes.Buffer
	if code := run([]string{"wait-enter"}, &out); code != 0 {
		t.Errorf("exit %d", code)
	}
	if !strings.Contains(out.String(), "enter to close") || strings.Contains(out.String(), "abc") {
		t.Errorf("output %q", out.String())
	}
}
