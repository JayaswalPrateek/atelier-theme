package main

import (
	"fmt"
	"io"
	"os"

	"charm.land/lipgloss/v2"
	"golang.org/x/sys/unix"
)

// cmdWaitEnter shows a quiet prompt and returns on Enter (or Ctrl+C / Ctrl+D).
// Other keys are swallowed: no echo, no masking dots.
func cmdWaitEnter(stdout io.Writer) int {
	prompt := lipgloss.NewStyle().Foreground(lipgloss.BrightBlack).Render("  enter to close")
	fd := int(os.Stdin.Fd())
	old, err := unix.IoctlGetTermios(fd, unix.TIOCGETA)
	if err != nil { // not a terminal: wait for a line
		fmt.Fprint(stdout, prompt)
		buf := make([]byte, 1)
		for {
			n, err := os.Stdin.Read(buf)
			if err != nil || (n == 1 && buf[0] == '\n') {
				return 0
			}
		}
	}
	raw := *old
	raw.Lflag &^= unix.ECHO | unix.ICANON | unix.ISIG | unix.IEXTEN
	raw.Cc[unix.VMIN], raw.Cc[unix.VTIME] = 1, 0
	if err := unix.IoctlSetTermios(fd, unix.TIOCSETA, &raw); err != nil {
		return 1
	}
	defer unix.IoctlSetTermios(fd, unix.TIOCSETA, old)
	fmt.Fprint(stdout, "\x1b[?25l"+prompt) // hide the cursor while waiting
	defer fmt.Fprint(stdout, "\x1b[?25h")
	buf := make([]byte, 64)
	for {
		n, err := os.Stdin.Read(buf)
		if err != nil {
			return 0
		}
		for _, b := range buf[:n] {
			switch b {
			case '\r', '\n', 3, 4: // Enter, Ctrl+C, Ctrl+D
				return 0
			}
		}
	}
}
