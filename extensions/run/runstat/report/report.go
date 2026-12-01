// Package report renders a run record, its history and its sibling profile as a
// terminal report: header, titled cards, deltas in their own gutter.
package report

import (
	"fmt"
	"math"
	"path/filepath"
	"runtime"
	"strings"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/JayaswalPrateek/atelier-theme/extensions/run/runstat/history"
	"github.com/JayaswalPrateek/atelier-theme/extensions/run/runstat/measure"
)

// Nerd Font glyphs (Font Awesome range, all below U+F300).
const (
	glyphOK     = ""
	glyphFail   = ""
	glyphStop   = ""
	glyphTime   = ""
	glyphCPU    = ""
	glyphMemory = ""
	glyphEnergy = ""
	glyphBuild  = ""
	glyphStar   = ""
	glyphRocket = ""
)

var (
	dim    = lipgloss.NewStyle().Foreground(lipgloss.BrightBlack)
	value  = lipgloss.NewStyle().Foreground(lipgloss.BrightWhite).Bold(true)
	unit   = lipgloss.NewStyle().Foreground(lipgloss.White)
	good   = lipgloss.NewStyle().Foreground(lipgloss.Green)
	bad    = lipgloss.NewStyle().Foreground(lipgloss.Red)
	warn   = lipgloss.NewStyle().Foreground(lipgloss.Yellow)
	accent = map[string]lipgloss.Style{
		"time":   lipgloss.NewStyle().Foreground(lipgloss.Blue).Bold(true),
		"cpu":    lipgloss.NewStyle().Foreground(lipgloss.Cyan).Bold(true),
		"memory": lipgloss.NewStyle().Foreground(lipgloss.Magenta).Bold(true),
		"energy": lipgloss.NewStyle().Foreground(lipgloss.Yellow).Bold(true),
		"build":  lipgloss.NewStyle().Foreground(lipgloss.Green).Bold(true),
	}
)

const (
	labelW = 13
	deltaW = 6
	vizMax = 20
)

// row is one line of a card: a label, a value, an optional visual, an optional delta.
type row struct {
	label, val, viz, delta string
}

type card struct {
	key, title, glyph string
	rows              []row
}

func truncate(s string, w int) string {
	if w <= 0 {
		return ""
	}
	return ansi.Truncate(s, w, "…")
}

// numUnit renders "372 ms" with a bright number and a softer unit.
func numUnit(s string) string {
	if i := strings.LastIndexByte(s, ' '); i > 0 {
		return value.Render(s[:i]) + " " + unit.Render(s[i+1:])
	}
	return value.Render(s)
}

func renderDelta(d history.Delta, ok bool) string {
	if !ok {
		return ""
	}
	switch d.Verdict {
	case history.Better:
		return good.Render(fmtPct(d.Pct))
	case history.Worse:
		return bad.Render(fmtPct(d.Pct))
	default:
		return dim.Render("≈")
	}
}

// renderCard draws a rounded card of total width w with the title set into the top border.
func renderCard(c card, w int, deltas bool) string {
	if len(c.rows) == 0 {
		return ""
	}
	inner := w - 4
	valW := inner - labelW
	if deltas {
		valW -= deltaW + 3
	}
	var lines []string
	for _, r := range c.rows {
		v := r.val
		// A visual that doesn't fit is left out rather than cut off.
		if r.viz != "" && lipgloss.Width(v)+2+lipgloss.Width(r.viz) <= valW {
			v += "  " + r.viz
		}
		line := fit(dim.Render(r.label), labelW, false) + fit(v, valW, false)
		if deltas {
			line += dim.Render(" │ ") + fit(r.delta, deltaW, true)
		}
		lines = append(lines, line)
	}
	body := lipgloss.NewStyle().
		Border(lipgloss.RoundedBorder()).BorderTop(false).
		BorderForeground(lipgloss.BrightBlack).
		Padding(0, 1).
		Render(strings.Join(lines, "\n"))
	bw := lipgloss.Width(body)
	title := accent[c.key].Render(c.glyph + " " + c.title)
	rest := bw - 4 - lipgloss.Width(title) - 1
	if rest < 1 {
		rest = 1
	}
	top := dim.Render("╭─ ") + title + dim.Render(" "+strings.Repeat("─", rest)+"╮")
	return top + "\n" + body
}

// Render draws the report for cur. hist holds earlier records of the same file and
// profile (oldest first); other is the latest record of the sibling profile, if any.
func Render(cur history.Record, hist []history.Record, other *history.Record, width int) string {
	if width > 140 {
		width = 140
	}
	if width < 40 {
		width = 40
	}
	// Only clean runs are compared: a crash or Ctrl+C says nothing about speed.
	clean := func(r *measure.Result) bool { return r != nil && r.ExitCode == 0 && !r.Interrupted }
	var prev *history.Record
	if clean(cur.Run) {
		for i := len(hist) - 1; i >= 0; i-- {
			if clean(hist[i].Run) {
				prev = &hist[i]
				break
			}
		}
	}
	deltaOf := map[string]history.Delta{}
	if prev != nil {
		for _, d := range history.Compare(cur, *prev) {
			deltaOf[d.Metric] = d
		}
	}
	dl := func(m string) string { d, ok := deltaOf[m]; return renderDelta(d, ok) }

	var out []string
	out = append(out, header(cur, hist, prev, width), "")

	cards := buildCards(cur, hist, dl)
	showDeltas := prev != nil
	if width >= 100 && len(cards) > 2 {
		colW := (width - 3) / 2
		var grid []card
		for _, c := range cards {
			if c.key != "build" {
				grid = append(grid, c)
			}
		}
		// Cards sit in rows of two; the shorter card of a row is padded to match.
		for i := 0; i < len(grid); i += 2 {
			if i+1 == len(grid) {
				out = append(out, indent(renderCard(grid[i], colW, showDeltas)))
				break
			}
			a, b := grid[i], grid[i+1]
			for len(a.rows) < len(b.rows) {
				a.rows = append(a.rows, row{})
			}
			for len(b.rows) < len(a.rows) {
				b.rows = append(b.rows, row{})
			}
			out = append(out, indent(lipgloss.JoinHorizontal(lipgloss.Top,
				renderCard(a, colW, showDeltas), " ", renderCard(b, colW, showDeltas))))
		}
		for _, c := range cards {
			if c.key == "build" {
				out = append(out, indent(renderCard(c, colW*2+1, false)))
			}
		}
	} else {
		for _, c := range cards {
			if s := renderCard(c, width-1, showDeltas && c.key != "build"); s != "" {
				out = append(out, indent(s))
			}
		}
	}
	if f := footer(cur, other, width); f != "" {
		out = append(out, "", f)
	}
	return strings.Join(out, "\n") + "\n"
}

func indent(s string) string {
	return lipgloss.NewStyle().PaddingLeft(1).Render(s)
}

func header(cur history.Record, hist []history.Record, prev *history.Record, width int) string {
	name := filepath.Base(cur.Source)
	var status string
	r := cur.Run
	switch {
	case cur.Build != nil && cur.Build.Failed:
		status = bad.Render(glyphFail + " build failed")
	case r == nil:
		status = bad.Render(glyphFail + " no run")
	case r.Interrupted:
		status = warn.Render(glyphStop + " interrupted")
	case r.Signal != "":
		status = bad.Render(glyphFail+" "+r.Signal) + dim.Render(fmt.Sprintf(" exit %d", r.ExitCode))
	case r.ExitCode != 0:
		status = bad.Render(fmt.Sprintf("%s exit %d", glyphFail, r.ExitCode))
	default:
		status = good.Render(glyphOK)
	}
	pill := lipgloss.NewStyle().Background(lipgloss.Blue).Foreground(lipgloss.Black).Bold(true).Padding(0, 1).Render(cur.Profile)
	left := " " + status + "  " + value.Render(name) + "  " + pill
	if cur.Build != nil && cur.Build.Toolchain != "" {
		left += "  " + dim.Render(shortToolchain(cur.Build.Toolchain))
	}

	var parts []string
	parts = append(parts, dim.Render(fmt.Sprintf("run %d", len(hist)+1)))
	switch {
	case prev == nil:
		parts = append(parts, dim.Render("first run"))
	case prev.SHA256 == cur.SHA256:
		parts = append(parts, dim.Render("vs last: same code"))
	default:
		parts = append(parts, warn.Render("vs last: code changed"))
	}
	if best, ok := history.Best(hist); ok && r != nil && r.ExitCode == 0 && r.WallNs < best {
		parts = append(parts, warn.Render(glyphStar+" new best"))
	}
	right := strings.Join(parts, dim.Render(" · "))
	gap := width - lipgloss.Width(left) - lipgloss.Width(right) - 1
	if gap < 2 {
		return truncate(left, width) + "\n" + fit(right, width-1, true)
	}
	return left + strings.Repeat(" ", gap) + right
}

// shortToolchain turns "Homebrew clang version 23.1.6" into "clang 23.1.6".
func shortToolchain(s string) string {
	s = strings.TrimPrefix(s, "Homebrew ")
	s = strings.Replace(s, " version ", " ", 1)
	return s
}

func buildCards(cur history.Record, hist []history.Record, dl func(string) string) []card {
	var cards []card
	r := cur.Run
	b := cur.Build

	if r != nil {
		var walls []float64
		start := len(hist) - 9
		if start < 0 {
			start = 0
		}
		for _, h := range hist[start:] {
			if h.Run != nil {
				walls = append(walls, float64(h.Run.WallNs))
			}
		}
		walls = append(walls, float64(r.WallNs))
		t := card{key: "time", title: "time", glyph: glyphTime}
		runViz := ""
		if len(walls) >= 3 {
			runViz = accent["time"].UnsetBold().Render(spark(walls, 10))
		}
		t.rows = append(t.rows, row{"run", numUnit(fmtDur(float64(r.WallNs))), runViz, dl("wall")})
		if b != nil && b.TimeNs > 0 {
			t.rows = append(t.rows, row{"build", numUnit(fmtDur(float64(b.TimeNs))), "", dl("build")})
		}
		if cpu := r.UserNs + r.SysNs; cpu > 0 {
			t.rows = append(t.rows, row{"on cpu", numUnit(fmtDur(float64(cpu))), "", dl("cpu")})
			t.rows = append(t.rows, row{"user · sys",
				numUnit(fmtDur(float64(r.UserNs))) + dim.Render(" · ") + numUnit(fmtDur(float64(r.SysNs))), "", ""})
		}
		if best, ok := history.Best(hist); ok {
			t.rows = append(t.rows, row{"best", numUnit(fmtDur(float64(best))), "", ""})
		}
		cards = append(cards, t)

		c := card{key: "cpu", title: "cpu", glyph: glyphCPU}
		cores := runtime.NumCPU()
		cpu := float64(r.UserNs + r.SysNs)
		if cpu > 0 && r.WallNs > 0 {
			busy := cpu / float64(r.WallNs)
			c.rows = append(c.rows, row{"cores busy",
				value.Render(fmt.Sprintf("%.2f", busy)) + unit.Render(fmt.Sprintf(" / %d", cores)),
				bar(busy/float64(cores), cores, accent["cpu"].UnsetBold(), dim), ""})
			if p := float64(r.PUserNs + r.PSysNs); p > 0 || r.PInstructions > 0 {
				share := p / cpu
				c.rows = append(c.rows, row{"p / e core",
					value.Render(fmt.Sprintf("%.0f%%", share*100)) + unit.Render(fmt.Sprintf(" / %.0f%%", (1-share)*100)),
					bar(share, 10, accent["cpu"].UnsetBold(), dim), ""})
			}
		}
		if r.Instructions > 0 {
			c.rows = append(c.rows, row{"instructions", numUnit(fmtCount(float64(r.Instructions))), "", dl("instructions")})
		}
		if r.Instructions > 0 && r.Cycles > 0 {
			c.rows = append(c.rows, row{"ipc", value.Render(fmt.Sprintf("%.2f", float64(r.Instructions)/float64(r.Cycles))), "", dl("ipc")})
			if cpu > 0 {
				c.rows = append(c.rows, row{"clock", numUnit(fmt.Sprintf("%.2f GHz", float64(r.Cycles)/cpu)), "", ""})
			}
		}
		if tl := cpuTimeline(r.Samples); tl != nil {
			c.rows = append(c.rows, row{"over time", accent["cpu"].UnsetBold().Render(spark(tl, vizMax)), "", ""})
		}
		cards = append(cards, c)

		m := card{key: "memory", title: "memory", glyph: glyphMemory}
		if r.PeakFootprintB > 0 {
			m.rows = append(m.rows, row{"peak", numUnit(fmtBytes(float64(r.PeakFootprintB))), "", dl("peak_memory")})
		}
		if r.MaxRSSB > 0 {
			m.rows = append(m.rows, row{"resident", numUnit(fmtBytes(float64(r.MaxRSSB))), "", ""})
		}
		if r.MinorFaults+r.MajorFaults > 0 {
			m.rows = append(m.rows,
				row{"minor faults", value.Render(fmtCount(float64(r.MinorFaults))), "", ""},
				row{"major faults", value.Render(fmtCount(float64(r.MajorFaults))), "", dl("major_faults")})
		}
		if tl := memTimeline(r.Samples); tl != nil {
			m.rows = append(m.rows, row{"over time", accent["memory"].UnsetBold().Render(spark(tl, vizMax)), "", ""})
		}
		cards = append(cards, m)

		e := card{key: "energy", title: "energy & os", glyph: glyphEnergy}
		if r.EnergyNJ > 0 {
			e.rows = append(e.rows, row{"energy", numUnit(fmtEnergy(float64(r.EnergyNJ))), "", dl("energy")})
			if r.WallNs > 0 {
				e.rows = append(e.rows, row{"avg power", numUnit(fmtPower(float64(r.EnergyNJ) / float64(r.WallNs))), "", ""})
			}
		}
		if r.VolCtx+r.InvolCtx > 0 {
			e.rows = append(e.rows,
				row{"waits", value.Render(fmtCount(float64(r.VolCtx))), "", ""},
				row{"preemptions", value.Render(fmtCount(float64(r.InvolCtx))), "", ""})
		}
		if r.DiskReadB > 0 {
			e.rows = append(e.rows, row{"disk read", numUnit(fmtBytes(float64(r.DiskReadB))), "", ""})
		}
		if r.DiskWriteB > 0 {
			e.rows = append(e.rows, row{"disk written", numUnit(fmtBytes(float64(r.DiskWriteB))), "", ""})
		}
		cards = append(cards, e)
	}

	if b != nil {
		bc := card{key: "build", title: "build", glyph: glyphBuild}
		if b.Toolchain != "" {
			bc.rows = append(bc.rows, row{"toolchain", value.Render(shortToolchain(b.Toolchain)), "", ""})
		}
		if b.BinaryB > 0 {
			bc.rows = append(bc.rows, row{"binary", numUnit(fmtBytes(float64(b.BinaryB))), "", ""})
		}
		if b.Flags != "" {
			bc.rows = append(bc.rows, row{"flags", unit.Render(b.Flags), "", ""})
		}
		if b.Failed && b.TimeNs > 0 {
			bc.rows = append(bc.rows, row{"failed after", numUnit(fmtDur(float64(b.TimeNs))), "", ""})
		}
		cards = append(cards, bc)
	}
	var kept []card
	for _, c := range cards {
		if len(c.rows) > 0 {
			kept = append(kept, c)
		}
	}
	return kept
}

// cpuTimeline turns cumulative CPU samples into cores busy per interval.
func cpuTimeline(s []measure.Sample) []float64 {
	if len(s) < 3 {
		return nil
	}
	var out []float64
	for i := 1; i < len(s); i++ {
		dt := float64(s[i].TNs - s[i-1].TNs)
		if dt <= 0 {
			continue
		}
		out = append(out, math.Max(0, float64(s[i].CPUNs)-float64(s[i-1].CPUNs))/dt)
	}
	return out
}

func memTimeline(s []measure.Sample) []float64 {
	if len(s) < 3 {
		return nil
	}
	out := make([]float64, len(s))
	for i, x := range s {
		out[i] = float64(x.FootprintB)
	}
	return out
}

func footer(cur history.Record, other *history.Record, width int) string {
	if other == nil || other.Run == nil || cur.Run == nil || other.Run.WallNs <= 0 || cur.Run.WallNs <= 0 ||
		other.Run.ExitCode != 0 || cur.Run.ExitCode != 0 {
		return ""
	}
	fast, slow := other, &cur
	if cur.Profile == "fast" {
		fast, slow = &cur, other
	}
	ratio := float64(slow.Run.WallNs) / float64(fast.Run.WallNs)
	word := "faster"
	if ratio < 1 {
		ratio, word = 1/ratio, "slower"
	}
	parts := []string{value.Render(fmt.Sprintf("%.1f×", ratio)) + unit.Render(" "+word)}
	if fast.Run.EnergyNJ > 0 && slow.Run.EnergyNJ > 0 {
		diff := float64(slow.Run.EnergyNJ) - float64(fast.Run.EnergyNJ)
		w := "less"
		if diff < 0 {
			diff, w = -diff, "more"
		}
		parts = append(parts, numUnit(fmtEnergy(diff))+unit.Render(" "+w+" energy"))
	}
	line := " " + accent["energy"].Render(glyphRocket) + "  " + dim.Render(fast.Profile+" vs "+slow.Profile+" on this code  ") +
		strings.Join(parts, dim.Render("  ·  "))
	return truncate(line, width)
}
