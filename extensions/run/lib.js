// Pure helpers for Atelier Run: which command runs a file, and how kitty is launched.
const path = require("path");

const FISH = "/opt/homebrew/bin/fish";

// The two buttons sit side by side; the second one's priority is this much lower.
const BUTTON_GAP = 0.01;

const TOOLTIPS = {
	run: "Run with safety checks  ⌃⌥R",
	fast: "Run optimized  ⌃⌥⇧R",
};

// File extension → command template. {profile} and {file} are filled in per run.
const DEFAULT_COMMANDS = {
	".cpp": "cxx -r {profile} {file}",
	".cc": "cxx -r {profile} {file}",
	".cxx": "cxx -r {profile} {file}",
	".c++": "cxx -r {profile} {file}",
	".py": "pyx {profile} {file}",
	".js": "jsx {profile} {file}",
	".mjs": "jsx {profile} {file}",
	".cjs": "jsx {profile} {file}",
	".ts": "jsx {profile} {file}",
	".mts": "jsx {profile} {file}",
	".go": "gox {profile} {file}",
	".java": "javax {profile} {file}",
};

function mergeCommands(user) {
	const out = { ...DEFAULT_COMMANDS };
	for (const [ext, tpl] of Object.entries(user || {})) {
		out[ext.toLowerCase()] = tpl;
	}
	return out;
}

// Quote s as a single fish word.
function fishQuote(s) {
	return "'" + s.replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";
}

// The fish command line that runs filePath under profile, with metrics written to "$s".
function commandFor(filePath, profile, map) {
	const tpl = map[path.extname(filePath).toLowerCase()];
	if (!tpl) return null;
	const [name, ...rest] = tpl.trim().split(/\s+/);
	// Replacer functions, so "$&"-style sequences in paths stay literal.
	const args = rest.map(w => w.replace("{profile}", () => profile).replace("{file}", () => fishQuote(filePath)));
	return [name, '--stats "$s"', ...args].join(" ");
}

// The fish script kitty runs: the command, the report, then wait for Enter (other keys ignored).
// kitty draws a line between split panes, and its colours are per kitty process,
// not per pane. Inside tode the run's pane hides that line while it is open and
// puts kitty's configured colours back when it ends or is closed.
const HIDE_BORDERS = "kitten @ set-colors --all active_border_color=none inactive_border_color=(kitten @ get-colors | string match -rg '^background\\s+(\\S+)') 2>/dev/null";
const RESTORE_BORDERS = "kitten @ set-colors --all --reset 2>/dev/null";

function wrapperScript(cmd, filePath, profile, { hideBorders = false } = {}) {
	const restore = hideBorders ? `${RESTORE_BORDERS}; ` : "";
	return [
		// fish -c has job control off, so Ctrl+C would also cancel this script and skip the
		// report. With it on, the program runs in its own process group and gets Ctrl+C alone.
		"status job-control full",
		...(hideBorders ? [HIDE_BORDERS] : []),
		"set -g s (mktemp -t atelier-run)",
		// Closing the window mid-run (SIGHUP) still removes the stats file.
		`function __atelier_run_cleanup --on-signal HUP --on-signal TERM; rm -f $s; ${restore}exit 129; end`,
		cmd,
		"echo",
		`runstat report $s --source ${fishQuote(filePath)} --profile ${profile}`,
		"rm -f $s",
		"runstat wait-enter",
		...(hideBorders ? [RESTORE_BORDERS] : []),
	].join("\n");
}

function kittyArgs(kittyPath, dir, title, script) {
	return [
		kittyPath,
		"-o", "macos_quit_when_last_window_closed=yes",
		"--start-as=fullscreen",
		"--title", title,
		"--directory", dir,
		FISH, "--login", "-c", script,
	];
}

// ---- tode (terminal-code: VS Code drawn inside a kitty window) ----------------
// There the editor already lives in kitty, so a run opens as a pane of that same
// kitty window (or a tab) through kitty's remote control instead of a second,
// full-screen kitty. That needs kitty's socket: `listen_on unix:kitty` in kitty.conf,
// which makes kitty listen on $TMPDIR/kitty-<pid>.

// tode installs this extension into every window it opens.
const TODE_BRIDGE = "tode.tode-bridge";

// atelierRun.tode → how `kitten @ launch` places the run.
const TODE_PLACEMENTS = {
	below: ["--type=window", "--location=hsplit"],
	right: ["--type=window", "--location=vsplit"],
	tab: ["--type=tab"],
};

// Sockets of running kitty processes among the names in dir ($TMPDIR).
function kittySockets(dir, names, alive) {
	return names
		.filter(n => /^kitty-\d+$/.test(n) && alive(Number(n.slice("kitty-".length))))
		.map(n => path.join(dir, n));
}

// In `kitten @ ls` output, the kitty window showing tode: the focused one if any,
// else the active one in its tab. tode's fish wrapper sets the user var in_tode;
// panes tode opens itself run its Electron with .../lib/tode/dist/main.js.
function todeWindow(osWindows) {
	const runsTode = w => Boolean(w.user_vars?.in_tode)
		|| [w.cmdline || [], ...(w.foreground_processes || []).map(p => p.cmdline || [])]
			.some(argv => argv.some(a => a.includes("/lib/tode/dist/")));
	const found = [];
	for (const os of osWindows || []) {
		for (const tab of os.tabs || []) {
			for (const w of tab.windows || []) {
				if (runsTode(w)) found.push({ id: w.id, focused: Boolean(w.is_focused), active: Boolean(w.is_active) });
			}
		}
	}
	const pick = found.find(w => w.focused) || found.find(w => w.active) || found[0];
	return pick ? pick.id : null;
}

// `kitten @` arguments: switch the tode window's tab to the splits layout (only
// that layout has split locations), open the run, close a previous run.
function kittenLayoutArgs(socket, windowId) {
	return ["@", "--to", `unix:${socket}`, "goto-layout", "--match", `window_id:${windowId}`, "splits"];
}

function kittenLaunchArgs(socket, windowId, placement, dir, title, script) {
	const where = TODE_PLACEMENTS[placement] || TODE_PLACEMENTS.below;
	const next = where.includes("--type=tab") ? ["--match", `window_id:${windowId}`] : ["--next-to", `id:${windowId}`, "--bias=50"];
	return ["@", "--to", `unix:${socket}`, "launch", ...where, ...next, "--cwd", dir, "--title", title, FISH, "--login", "-c", script];
}

function kittenCloseArgs(socket, windowId) {
	return ["@", "--to", `unix:${socket}`, "close-window", "--match", `id:${windowId}`, "--ignore-no-match"];
}

// "/opt/homebrew/bin/kitty" → "/opt/homebrew/bin/kitten" (both ship in kitty.app and Homebrew links both)
function kittenPath(kittyPath) {
	return path.join(path.dirname(kittyPath), "kitten");
}

// "/Applications/Visual Studio Code.app/Contents/Resources/app" → "/Applications/Visual Studio Code.app"
function appBundleFrom(appRoot) {
	let dir = appRoot;
	while (dir && dir !== path.dirname(dir)) {
		if (dir.endsWith(".app")) return dir;
		dir = path.dirname(dir);
	}
	return null;
}

module.exports = {
	BUTTON_GAP, TOOLTIPS, DEFAULT_COMMANDS, mergeCommands, fishQuote, commandFor, wrapperScript, kittyArgs, appBundleFrom,
	TODE_BRIDGE, TODE_PLACEMENTS, HIDE_BORDERS, RESTORE_BORDERS, kittySockets, todeWindow, kittenLayoutArgs, kittenLaunchArgs, kittenCloseArgs, kittenPath,
};
