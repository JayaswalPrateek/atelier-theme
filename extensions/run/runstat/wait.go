package main

import (
	"fmt"
	"io"
	"os"

	"golang.org/x/sys/unix"
)

// cmdWaitEnter waits silently for Enter (or Ctrl+C / Ctrl+D). Other keys are swallowed:
// no echo, no masking dots, no prompt text; the cursor is hidden while it waits.
func cmdWaitEnter(stdout io.Writer) int {
	fd := int(os.Stdin.Fd())
	old, err := unix.IoctlGetTermios(fd, unix.TIOCGETA)
	if err != nil { // not a terminal: wait for a line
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
	fmt.Fprint(stdout, "\x1b[?25l") // hide the cursor while waiting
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
