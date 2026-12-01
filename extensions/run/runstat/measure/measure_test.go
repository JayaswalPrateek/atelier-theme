package measure

import (
	"fmt"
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

// startInterruptible runs script under Run; the script must write its pid to $PIDFILE.
func startInterruptible(t *testing.T, script string) (chan Result, int) {
	t.Helper()
	pidfile := filepath.Join(t.TempDir(), "pid")
	t.Setenv("PIDFILE", pidfile)
	done := make(chan Result, 1)
	go func() {
		r, _ := Run([]string{"sh", "-c", script}, every)
		done <- r
	}()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if b, err := os.ReadFile(pidfile); err == nil && len(b) > 0 {
			var pid int
			fmt.Sscan(string(b), &pid)
			if pid > 0 {
				return done, pid
			}
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("child never wrote its pid")
	return nil, 0
}

// Ctrl+C in a terminal signals the whole foreground group: runstat and the program.
func interruptGroup(child int) {
	syscall.Kill(os.Getpid(), syscall.SIGINT)
	syscall.Kill(child, syscall.SIGINT)
}

func TestInterrupt(t *testing.T) {
	done, pid := startInterruptible(t, `echo $$ > "$PIDFILE"; exec sleep 30`)
	interruptGroup(pid)
	select {
	case r := <-done:
		if !r.Interrupted {
			t.Errorf("Interrupted = false (Signal=%q)", r.Signal)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("Run did not return after SIGINT")
	}
}

func TestInterruptHandledByProgram(t *testing.T) {
	// Like the JVM: catches SIGINT and exits 130 instead of dying by the signal.
	done, pid := startInterruptible(t, `echo $$ > "$PIDFILE"; trap 'exit 130' INT; while :; do sleep 0.05; done`)
	interruptGroup(pid)
	select {
	case r := <-done:
		if !r.Interrupted || r.ExitCode != 130 {
			t.Errorf("Interrupted=%v ExitCode=%d, want true/130", r.Interrupted, r.ExitCode)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("Run did not return")
	}
}
