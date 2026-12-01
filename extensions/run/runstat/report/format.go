package report

import (
	"fmt"
	"math"
	"strings"

	"charm.land/lipgloss/v2"
)

const minus = "−"

// sig3 formats v with three significant digits, dropping a trailing ".0".
func sig3(v float64) string {
	switch a := math.Abs(v); {
	case a >= 100:
		return fmt.Sprintf("%.0f", v)
	case a >= 10:
		return strings.TrimSuffix(fmt.Sprintf("%.1f", v), ".0")
	default:
		return strings.TrimSuffix(strings.TrimSuffix(fmt.Sprintf("%.2f", v), "0"), ".0")
	}
}

func fmtDur(ns float64) string {
	switch {
	case ns < 1e3:
		return fmt.Sprintf("%.0f ns", ns)
	case ns < 1e6:
		return sig3(ns/1e3) + " µs"
	case ns < 1e9:
		return sig3(ns/1e6) + " ms"
	case ns < 60e9:
		return sig3(ns/1e9) + " s"
	default:
		s := int(ns / 1e9)
		return fmt.Sprintf("%dm %02ds", s/60, s%60)
	}
}

func fmtBytes(b float64) string {
	units := []string{"B", "KiB", "MiB", "GiB", "TiB"}
	i := 0
	for b >= 1024 && i < len(units)-1 {
		b /= 1024
		i++
	}
	if i == 0 {
		return fmt.Sprintf("%.0f B", b)
	}
	return sig3(b) + " " + units[i]
}

func fmtCount(n float64) string {
	switch {
	case n >= 1e9:
		return sig3(n/1e9) + " G"
	case n >= 1e6:
		return sig3(n/1e6) + " M"
	case n >= 1e3:
		return sig3(n/1e3) + " k"
	default:
		return fmt.Sprintf("%.0f", n)
	}
}

func fmtEnergy(nj float64) string {
	switch {
	case nj >= 1e9:
		return sig3(nj/1e9) + " J"
	case nj >= 1e6:
		return sig3(nj/1e6) + " mJ"
	default:
		return sig3(nj/1e3) + " µJ"
	}
}

func fmtPower(w float64) string {
	if w >= 1 {
		return sig3(w) + " W"
	}
	return sig3(w*1e3) + " mW"
}

func fmtPct(p float64) string {
	sign := "+"
	if p < 0 {
		sign = minus
	}
	a := math.Abs(p)
	if a < 10 {
		return fmt.Sprintf("%s%.1f%%", sign, a)
	}
	return fmt.Sprintf("%s%.0f%%", sign, a)
}

var ticks = []rune("▁▂▃▄▅▆▇█")

// spark draws vals as a sparkline of exactly width cells, averaging into buckets.
func spark(vals []float64, width int) string {
	if len(vals) == 0 || width <= 0 {
		return ""
	}
	if len(vals) < width {
		width = len(vals)
	}
	buckets := make([]float64, width)
	for i := range buckets {
		lo := i * len(vals) / width
		hi := (i + 1) * len(vals) / width
		if hi <= lo {
			hi = lo + 1
		}
		sum := 0.0
		for _, v := range vals[lo:hi] {
			sum += v
		}
		buckets[i] = sum / float64(hi-lo)
	}
	lo, hi := buckets[0], buckets[0]
	for _, v := range buckets {
		lo, hi = math.Min(lo, v), math.Max(hi, v)
	}
	var b strings.Builder
	for _, v := range buckets {
		i := 0
		if hi == lo && hi > 0 {
			i = len(ticks) / 2
		} else if hi > lo {
			i = int((v - lo) / (hi - lo) * float64(len(ticks)-1))
		}
		b.WriteRune(ticks[i])
	}
	return b.String()
}

var eighths = []rune(" ▏▎▍▌▋▊▉")

// bar draws frac (0..1) across cells, with eighth-cell precision on the edge.
func bar(frac float64, cells int, on, off lipgloss.Style) string {
	frac = math.Max(0, math.Min(1, frac))
	total := int(math.Round(frac * float64(cells*8)))
	full, part := total/8, total%8
	s := strings.Repeat("█", full)
	if part > 0 {
		s += string(eighths[part])
		full++
	}
	return on.Render(s) + off.Render(strings.Repeat("░", cells-full))
}

// fit pads or truncates s (which may contain ANSI) to exactly w cells.
func fit(s string, w int, right bool) string {
	sw := lipgloss.Width(s)
	if sw > w {
		return truncate(s, w)
	}
	pad := strings.Repeat(" ", w-sw)
	if right {
		return pad + s
	}
	return s + pad
}
