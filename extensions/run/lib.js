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
function wrapperScript(cmd, filePath, profile) {
	return [
		// fish -c has job control off, so Ctrl+C would also cancel this script and skip the
		// report. With it on, the program runs in its own process group and gets Ctrl+C alone.
		"status job-control full",
		"set -g s (mktemp -t atelier-run)",
		// Closing the window mid-run (SIGHUP) still removes the stats file.
		"function __atelier_run_cleanup --on-signal HUP --on-signal TERM; rm -f $s; exit 129; end",
		cmd,
		"echo",
		`runstat report $s --source ${fishQuote(filePath)} --profile ${profile}`,
		"rm -f $s",
		"runstat wait-enter",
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

// "/Applications/Visual Studio Code.app/Contents/Resources/app" → "/Applications/Visual Studio Code.app"
function appBundleFrom(appRoot) {
	let dir = appRoot;
	while (dir && dir !== path.dirname(dir)) {
		if (dir.endsWith(".app")) return dir;
		dir = path.dirname(dir);
	}
	return null;
}

module.exports = { BUTTON_GAP, TOOLTIPS, DEFAULT_COMMANDS, mergeCommands, fishQuote, commandFor, wrapperScript, kittyArgs, appBundleFrom };
