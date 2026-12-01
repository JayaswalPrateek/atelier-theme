package history

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/JayaswalPrateek/atelier-theme/extensions/run/runstat/measure"
)

func rec(sha string, wallMs float64) Record {
	return Record{
		Time: time.Now(), Source: "/a/b c.cpp", Profile: "dev", SHA256: sha,
		Run: &measure.Result{WallNs: int64(wallMs * 1e6), Instructions: 1000, Cycles: 500},
	}
}

func find(ds []Delta, m string) (Delta, bool) {
	for _, d := range ds {
		if d.Metric == m {
			return d, true
		}
	}
	return Delta{}, false
}

func TestRoundTrip(t *testing.T) {
	dir := t.TempDir()
	for i := 1; i <= 3; i++ {
		if err := Append(dir, rec("x", float64(i))); err != nil {
			t.Fatal(err)
		}
	}
	f := rec("x", 9)
	f.Profile = "fast"
	Append(dir, f)
	got, err := Load(dir, "/a/b c.cpp", "dev")
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 3 {
		t.Fatalf("len = %d, want 3", len(got))
	}
	for i, r := range got {
		if r.Run.WallNs != int64((i+1)*1e6) {
			t.Errorf("record %d wall = %d, out of order", i, r.Run.WallNs)
		}
	}
}

func TestKeyIsolation(t *testing.T) {
	dir := t.TempDir()
	a := rec("x", 1)
	b := rec("x", 1)
	b.Source = "/other.cpp"
	Append(dir, a)
	Append(dir, b)
	entries, _ := os.ReadDir(dir)
	if len(entries) != 2 {
		t.Fatalf("files = %d, want 2", len(entries))
	}
	name := keyFile("/a/b c.cpp", "dev")
	if len(name) != 16+len(".jsonl") || filepath.Ext(name) != ".jsonl" {
		t.Errorf("key file name %q", name)
	}
}

func TestNoiseSameSource(t *testing.T) {
	d, ok := find(Compare(rec("s", 102), rec("s", 100)), "wall")
	if !ok || d.Verdict != Noise {
		t.Errorf("got %+v, want Noise", d)
	}
}

func TestTinyRunNoise(t *testing.T) {
	d, _ := find(Compare(rec("s", 10.9), rec("s", 10)), "wall")
	if d.Verdict != Noise {
		t.Errorf("+9%% on a 10 ms run: got %v, want Noise", d.Verdict)
	}
}

func TestBetterWorse(t *testing.T) {
	d, _ := find(Compare(rec("s", 90), rec("s", 100)), "wall")
	if d.Verdict != Better || d.Pct > -9.99 || d.Pct < -10.01 {
		t.Errorf("100→90: %+v", d)
	}
	d, _ = find(Compare(rec("s", 120), rec("s", 100)), "wall")
	if d.Verdict != Worse {
		t.Errorf("100→120: %+v", d)
	}
	cur, prev := rec("s", 100), rec("s", 100)
	prev.Run.Cycles, cur.Run.Cycles = 500, 400 // ipc 2.0 → 2.5
	d, _ = find(Compare(cur, prev), "ipc")
	if d.Verdict != Better {
		t.Errorf("ipc up: %+v", d)
	}
}

func TestChangedSource(t *testing.T) {
	d, _ := find(Compare(rec("new", 102), rec("old", 100)), "wall")
	if d.Verdict != Worse {
		t.Errorf("changed source +2%%: %v, want Worse", d.Verdict)
	}
}

func TestSkipsMissing(t *testing.T) {
	prev := rec("s", 100)
	prev.Run = nil
	if ds := Compare(rec("s", 100), prev); ds != nil {
		t.Errorf("got %v, want nil", ds)
	}
}

func TestCorruptLine(t *testing.T) {
	dir := t.TempDir()
	Append(dir, rec("x", 1))
	f, _ := os.OpenFile(filepath.Join(dir, keyFile("/a/b c.cpp", "dev")), os.O_APPEND|os.O_WRONLY, 0)
	f.WriteString("{not json\n")
	f.Close()
	Append(dir, rec("x", 2))
	got, err := Load(dir, "/a/b c.cpp", "dev")
	if err != nil || len(got) != 2 {
		t.Errorf("len=%d err=%v, want 2 records", len(got), err)
	}
}

func TestBest(t *testing.T) {
	if _, ok := Best(nil); ok {
		t.Error("Best(nil) ok")
	}
	w, ok := Best([]Record{rec("a", 5), rec("a", 3), rec("a", 4)})
	if !ok || w != 3e6 {
		t.Errorf("Best = %d", w)
	}
}

func TestBestIgnoresFailures(t *testing.T) {
	crashed := rec("a", 1)
	crashed.Run.ExitCode = 139
	w, ok := Best([]Record{rec("a", 5), crashed})
	if !ok || w != 5e6 {
		t.Errorf("Best = %d, want 5ms (crash excluded)", w)
	}
}

func TestEnergyNoiseOnTinyRuns(t *testing.T) {
	cur, prev := rec("s", 5), rec("s", 5)
	prev.Run.EnergyNJ, cur.Run.EnergyNJ = 1_000_000, 1_520_000 // +52% on a 5 ms run
	d, ok := find(Compare(cur, prev), "energy")
	if !ok || d.Verdict != Noise {
		t.Errorf("tiny-run energy +52%%: %+v, want Noise", d)
	}
}

func TestAppendDropsSamples(t *testing.T) {
	dir := t.TempDir()
	r := rec("x", 1)
	r.Run.Samples = make([]measure.Sample, 1000)
	Append(dir, r)
	got, _ := Load(dir, "/a/b c.cpp", "dev")
	if len(got) != 1 || got[0].Run.Samples != nil {
		t.Errorf("samples stored in history: %d", len(got[0].Run.Samples))
	}
	if len(r.Run.Samples) != 1000 {
		t.Error("Append modified the caller's record")
	}
}
