package measure

import (
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"testing"
	"time"
)

const every = 25 * time.Millisecond

func TestWall(t *testing.T) {
	r, err := Run([]string{"/bin/sleep", "0.2"}, every)
	if err != nil {
		t.Fatal(err)
	}
	if r.WallNs < 200e6 {
		t.Errorf("WallNs = %d, want >= 200ms", r.WallNs)
	}
	if r.ExitCode != 0 {
		t.Errorf("ExitCode = %d", r.ExitCode)
	}
}

func TestCounters(t *testing.T) {
	bin := filepath.Join(t.TempDir(), "burn")
	if out, err := exec.Command("go", "build", "-o", bin, "testdata/burn.go").CombinedOutput(); err != nil {
		t.Fatalf("build burn: %v\n%s", err, out)
	}
	r, err := Run([]string{bin}, every)
	if err != nil {
		t.Fatal(err)
	}
	if r.Instructions <= 1e8 {
		t.Errorf("Instructions = %d", r.Instructions)
	}
	if r.Cycles == 0 {
		t.Error("Cycles = 0")
	}
	if r.EnergyNJ == 0 {
		t.Error("EnergyNJ = 0")
	}
	if r.UserNs <= 1e8 {
		t.Errorf("UserNs = %d", r.UserNs)
	}
	if len(r.Samples) < 5 {
		t.Errorf("len(Samples) = %d", len(r.Samples))
	}
	if r.PeakFootprintB == 0 {
		t.Error("PeakFootprintB = 0")
	}
	if r.MaxRSSB < 32<<20 {
		t.Errorf("MaxRSSB = %d, want >= 32 MiB", r.MaxRSSB)
	}
}

func TestExitCode(t *testing.T) {
	r, err := Run([]string{"sh", "-c", "exit 3"}, every)
	if err != nil {
		t.Fatal(err)
	}
	if r.ExitCode != 3 || r.Signal != "" {
		t.Errorf("ExitCode=%d Signal=%q", r.ExitCode, r.Signal)
	}
}

func TestSignal(t *testing.T) {
	r, err := Run([]string{"sh", "-c", "kill -SEGV $$"}, every)
	if err != nil {
		t.Fatal(err)
	}
	if r.Signal != "SIGSEGV" {
		t.Errorf("Signal = %q", r.Signal)
	}
}

func TestStdinPassthrough(t *testing.T) {
	pr, pw, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	pw.WriteString("42\n")
	pw.Close()
	old := os.Stdin
	os.Stdin = pr
	defer func() { os.Stdin = old }()
	r, err := Run([]string{"sh", "-c", `read x; test "$x" = 42`}, every)
	if err != nil {
		t.Fatal(err)
	}
	if r.ExitCode != 0 {
		t.Errorf("ExitCode = %d, stdin not passed through", r.ExitCode)
	}
}

func TestForwardsHangup(t *testing.T) {
	done := make(chan Result, 1)
	go func() {
		r, _ := Run([]string{"/bin/sleep", "30"}, every)
		done <- r
	}()
	time.Sleep(200 * time.Millisecond)
	syscall.Kill(os.Getpid(), syscall.SIGHUP)
	select {
	case r := <-done:
		if r.Signal != "SIGHUP" {
			t.Errorf("Signal = %q, want SIGHUP", r.Signal)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("Run did not return after SIGHUP")
	}
}

func TestInterrupt(t *testing.T) {
	done := make(chan Result, 1)
	go func() {
		r, _ := Run([]string{"/bin/sleep", "30"}, every)
		done <- r
	}()
	time.Sleep(200 * time.Millisecond)
	out, _ := exec.Command("pkill", "-INT", "-f", "^/bin/sleep 30$").CombinedOutput()
	_ = out
	select {
	case r := <-done:
		if !r.Interrupted {
			t.Errorf("Interrupted = false (Signal=%q)", r.Signal)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("Run did not return after SIGINT to child")
	}
}
