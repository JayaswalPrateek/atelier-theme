// Package measure runs one program and records what macOS can tell about it:
// time, CPU counters split by core type, energy, memory and scheduling.
package measure

import (
	"fmt"
	"os"
	"os/exec"
	"os/signal"
	"syscall"
	"time"

	"golang.org/x/sys/unix"
)

// Sample is one point of the timeline taken while the program runs.
type Sample struct {
	TNs        int64  `json:"t_ns"`
	CPUNs      uint64 `json:"cpu_ns"`
	FootprintB uint64 `json:"footprint_b"`
}

// Result is everything measured about one run. Zero means "not measured".
type Result struct {
	Argv           []string `json:"argv"`
	WallNs         int64    `json:"wall_ns"`
	ExitCode       int      `json:"exit_code"`
	Signal         string   `json:"signal,omitempty"`
	Interrupted    bool     `json:"interrupted,omitempty"`
	UserNs         uint64   `json:"user_ns"`
	SysNs          uint64   `json:"sys_ns"`
	PUserNs        uint64   `json:"p_user_ns"`
	PSysNs         uint64   `json:"p_sys_ns"`
	Instructions   uint64   `json:"instructions"`
	Cycles         uint64   `json:"cycles"`
	PInstructions  uint64   `json:"p_instructions"`
	PCycles        uint64   `json:"p_cycles"`
	EnergyNJ       uint64   `json:"energy_nj"`
	PEnergyNJ      uint64   `json:"p_energy_nj"`
	PeakFootprintB uint64   `json:"peak_footprint_b"`
	MaxRSSB        uint64   `json:"max_rss_b"`
	MinorFaults    uint64   `json:"minor_faults"`
	MajorFaults    uint64   `json:"major_faults"`
	Pageins        uint64   `json:"pageins"`
	VolCtx         uint64   `json:"vol_ctx"`
	InvolCtx       uint64   `json:"invol_ctx"`
	DiskReadB      uint64   `json:"disk_read_b"`
	DiskWriteB     uint64   `json:"disk_write_b"`
	RunnableNs     uint64   `json:"runnable_ns"`
	Samples        []Sample `json:"samples,omitempty"`
}

// Run starts argv with this process's stdin/stdout/stderr, samples it every `every`,
// and returns its counters after it exits. SIGHUP and SIGTERM sent to runstat are
// forwarded to the program; SIGINT is left for the terminal to deliver to it.
func Run(argv []string, every time.Duration) (Result, error) {
	res := Result{Argv: argv}
	if len(argv) == 0 {
		return res, fmt.Errorf("no program given")
	}

	// Catch (not ignore) these: an ignored signal would stay ignored in the child.
	sigs := make(chan os.Signal, 4)
	signal.Notify(sigs, syscall.SIGHUP, syscall.SIGTERM, syscall.SIGINT)
	defer signal.Stop(sigs)

	cmd := exec.Command(argv[0], argv[1:]...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	start := time.Now()
	if err := cmd.Start(); err != nil {
		return res, err
	}
	pid := cmd.Process.Pid

	exited := make(chan error, 1)
	go func() { exited <- waitNoReap(pid) }()

	tick := time.NewTicker(every)
	defer tick.Stop()
	var waitErr error
	gotINT := false
loop:
	for {
		select {
		case waitErr = <-exited:
			break loop
		case s := <-sigs:
			if s == syscall.SIGINT {
				gotINT = true // the terminal delivers it to the program too
			} else {
				syscall.Kill(pid, s.(syscall.Signal))
			}
		case <-tick.C:
			if ru, err := readRusage(pid); err == nil {
				res.Samples = append(res.Samples, Sample{
					TNs:        time.Since(start).Nanoseconds(),
					CPUNs:      ru.UserNs + ru.SysNs,
					FootprintB: ru.PhysFootprintB,
				})
			}
		}
	}
	res.WallNs = time.Since(start).Nanoseconds()
	if waitErr != nil {
		return res, waitErr
	}

	if ru, err := readRusage(pid); err == nil {
		res.UserNs, res.SysNs = ru.UserNs, ru.SysNs
		res.PUserNs, res.PSysNs = ru.PUserNs, ru.PSysNs
		res.Instructions, res.Cycles = ru.Instructions, ru.Cycles
		res.PInstructions, res.PCycles = ru.PInstructions, ru.PCycles
		res.EnergyNJ, res.PEnergyNJ = ru.EnergyNJ, ru.PEnergyNJ
		res.PeakFootprintB = ru.PeakFootprintB
		res.Pageins = ru.Pageins
		res.DiskReadB, res.DiskWriteB = ru.DiskReadB, ru.DiskWriteB
		res.RunnableNs = ru.RunnableNs
	}

	var ws syscall.WaitStatus
	var ru syscall.Rusage
	for {
		_, err := syscall.Wait4(pid, &ws, 0, &ru)
		if err == syscall.EINTR {
			continue
		}
		if err != nil {
			return res, err
		}
		break
	}
	res.MaxRSSB = uint64(ru.Maxrss) // bytes on macOS
	res.MinorFaults, res.MajorFaults = uint64(ru.Minflt), uint64(ru.Majflt)
	res.VolCtx, res.InvolCtx = uint64(ru.Nvcsw), uint64(ru.Nivcsw)

	switch {
	case ws.Signaled():
		res.Signal = unix.SignalName(ws.Signal())
		res.ExitCode = 128 + int(ws.Signal())
		res.Interrupted = ws.Signal() == syscall.SIGINT
	default:
		res.ExitCode = ws.ExitStatus()
		// Programs that catch Ctrl+C (the JVM, Python's KeyboardInterrupt) exit normally.
		res.Interrupted = gotINT && res.ExitCode != 0
	}
	return res, nil
}
