"""Run a fish script in a pseudo-terminal like kitty does, press keys, print everything.

usage: python3 -I pty_run.py SCRIPT WAIT_FOR KEYS_HEX [TIMEOUT]
Waits until WAIT_FOR appears in the output, sends KEYS (hex), then sends Enter once the
close wait has started (runstat wait-enter hides the cursor: ESC[?25l), and prints the
whole transcript.
"""
import os, pty, select, sys, time

script, wait_for = sys.argv[1], sys.argv[2].encode()
hangup = sys.argv[3] == "HUP"  # close the terminal instead of typing, like closing the window
keys = b"" if hangup else bytes.fromhex(sys.argv[3])
timeout = float(sys.argv[4]) if len(sys.argv) > 4 else 20
CLOSE_WAIT = b"\x1b[?25l"
if wait_for == b"CLOSE_WAIT":
    wait_for = CLOSE_WAIT
pid, fd = pty.fork()
if pid == 0:
    os.execvp("/opt/homebrew/bin/fish", ["fish", "--login", "-c", script])
out, sent_keys, sent_enter = b"", False, False
end = time.time() + timeout
while time.time() < end:
    r, _, _ = select.select([fd], [], [], 0.1)
    if r:
        try:
            chunk = os.read(fd, 65536)
        except OSError:
            break
        if not chunk:
            break
        out += chunk
    if not sent_keys and wait_for in out:
        time.sleep(0.3)
        if hangup:
            os.close(fd)
            break
        os.write(fd, keys)
        sent_keys = True
    if sent_keys and not sent_enter and CLOSE_WAIT in out:
        time.sleep(0.3)
        os.write(fd, b"\r")
        sent_enter = True
_, status = os.waitpid(pid, 0)
sys.stdout.write(out.decode("utf-8", "replace"))
sys.stdout.write(f"\n[exit {os.waitstatus_to_exitcode(status)}]\n")
