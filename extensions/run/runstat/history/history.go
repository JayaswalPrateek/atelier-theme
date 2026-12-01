// Package history stores past runs per (source file, profile) and compares runs.
package history

import (
	"bufio"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"time"

	"github.com/JayaswalPrateek/atelier-theme/extensions/run/runstat/measure"
)

// Build describes the compile step, when there is one.
type Build struct {
	TimeNs    int64  `json:"time_ns"`
	BinaryB   int64  `json:"binary_b,omitempty"`
	Toolchain string `json:"toolchain,omitempty"`
	Flags     string `json:"flags,omitempty"`
	Failed    bool   `json:"failed,omitempty"`
}

// Record is one run of one file under one profile.
type Record struct {
	Time    time.Time       `json:"time"`
	Source  string          `json:"source"`
	Profile string          `json:"profile"`
	SHA256  string          `json:"sha256"`
	Build   *Build          `json:"build,omitempty"`
	Run     *measure.Result `json:"run,omitempty"`
}

// Dir is where history lives: $XDG_STATE_HOME/atelier-run or ~/.local/state/atelier-run.
func Dir() string {
	if x := os.Getenv("XDG_STATE_HOME"); x != "" {
		return filepath.Join(x, "atelier-run")
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".local", "state", "atelier-run")
}

func keyFile(source, profile string) string {
	sum := sha256.Sum256([]byte(source + "\x00" + profile))
	return hex.EncodeToString(sum[:])[:16] + ".jsonl"
}

// Load returns the records for source+profile, oldest first. Unreadable lines are skipped.
func Load(dir, source, profile string) ([]Record, error) {
	f, err := os.Open(filepath.Join(dir, keyFile(source, profile)))
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	defer f.Close()
	var out []Record
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 1<<20), 16<<20)
	for sc.Scan() {
		var r Record
		if json.Unmarshal(sc.Bytes(), &r) == nil {
			out = append(out, r)
		}
	}
	return out, sc.Err()
}

// Append adds r to its history file, creating dir if needed.
func Append(dir string, r Record) error {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	// Timelines are only drawn for the current run; keeping them would bloat every line.
	if r.Run != nil && r.Run.Samples != nil {
		run := *r.Run
		run.Samples = nil
		r.Run = &run
	}
	line, err := json.Marshal(r)
	if err != nil {
		return err
	}
	f, err := os.OpenFile(filepath.Join(dir, keyFile(r.Source, r.Profile)), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = f.Write(append(line, '\n'))
	return err
}

// Verdict says how a metric moved between two runs.
type Verdict int

const (
	Better Verdict = iota
	Worse
	Noise
	Changed
)

// Delta is one metric compared between the current and previous run.
type Delta struct {
	Metric    string
	Cur, Prev float64
	Pct       float64
	Verdict   Verdict
}

type metric struct {
	name         string
	higherBetter bool
	get          func(Record) float64
}

var metrics = []metric{
	{"wall", false, func(r Record) float64 { return float64(r.Run.WallNs) }},
	{"build", false, func(r Record) float64 {
		if r.Build == nil {
			return 0
		}
		return float64(r.Build.TimeNs)
	}},
	{"cpu", false, func(r Record) float64 { return float64(r.Run.UserNs + r.Run.SysNs) }},
	{"instructions", false, func(r Record) float64 { return float64(r.Run.Instructions) }},
	{"ipc", true, func(r Record) float64 {
		if r.Run.Cycles == 0 {
			return 0
		}
		return float64(r.Run.Instructions) / float64(r.Run.Cycles)
	}},
	{"peak_memory", false, func(r Record) float64 { return float64(r.Run.PeakFootprintB) }},
	{"energy", false, func(r Record) float64 { return float64(r.Run.EnergyNJ) }},
	{"major_faults", false, func(r Record) float64 { return float64(r.Run.MajorFaults) }},
}

// Compare returns the deltas of cur against prev. With an unchanged source, moves
// inside the noise band (±3%, ±10% for runs under 50 ms) are Noise.
func Compare(cur, prev Record) []Delta {
	if cur.Run == nil || prev.Run == nil {
		return nil
	}
	band := 3.0
	if cur.Run.WallNs < 50e6 || prev.Run.WallNs < 50e6 {
		band = 10.0
	}
	same := cur.SHA256 != "" && cur.SHA256 == prev.SHA256
	tiny := cur.Run.WallNs < 50e6 || prev.Run.WallNs < 50e6
	var out []Delta
	for _, m := range metrics {
		c, p := m.get(cur), m.get(prev)
		if c == 0 || p == 0 {
			continue
		}
		pct := (c - p) / p * 100
		d := Delta{Metric: m.name, Cur: c, Prev: p, Pct: pct}
		improved := (pct < 0) != m.higherBetter
		switch {
		case pct == 0 || (same && math.Abs(pct) < band):
			d.Verdict = Noise
		case same && m.name == "energy" && (tiny || math.Abs(pct) < 10):
			// Energy counters swing far more than time on short runs.
			d.Verdict = Noise
		case improved:
			d.Verdict = Better
		default:
			d.Verdict = Worse
		}
		out = append(out, d)
	}
	return out
}

// Best returns the lowest wall time among runs that exited cleanly.
func Best(h []Record) (int64, bool) {
	var best int64
	ok := false
	for _, r := range h {
		if r.Run == nil || r.Run.WallNs <= 0 || r.Run.ExitCode != 0 {
			continue
		}
		if !ok || r.Run.WallNs < best {
			best, ok = r.Run.WallNs, true
		}
	}
	return best, ok
}
