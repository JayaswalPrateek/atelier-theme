const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const lib = require("../lib.js");

test("commandFor maps every supported extension", () => {
	const cases = {
		"/a/x.cpp": "cxx", "/a/x.cc": "cxx", "/a/x.cxx": "cxx", "/a/x.c++": "cxx",
		"/a/x.py": "pyx",
		"/a/x.js": "jsx", "/a/x.mjs": "jsx", "/a/x.cjs": "jsx", "/a/x.ts": "jsx", "/a/x.mts": "jsx",
		"/a/x.go": "gox", "/a/X.java": "javax",
	};
	for (const [file, cmd] of Object.entries(cases)) {
		const got = lib.commandFor(file, "dev", lib.DEFAULT_COMMANDS);
		assert.ok(got && got.startsWith(cmd + " --stats \"$s\" "), `${file} → ${got}`);
		assert.ok(got.includes("dev"), `${file} profile missing: ${got}`);
		assert.ok(got.includes(lib.fishQuote(file)), `${file} path missing: ${got}`);
	}
});

test("commandFor keeps cxx's -r before the profile", () => {
	assert.equal(lib.commandFor("/a/x.cpp", "fast", lib.DEFAULT_COMMANDS), "cxx --stats \"$s\" -r fast '/a/x.cpp'");
});

test("commandFor returns null for unsupported files and is case-insensitive", () => {
	assert.equal(lib.commandFor("/a/x.h", "dev", lib.DEFAULT_COMMANDS), null);
	assert.equal(lib.commandFor("/a/notes.txt", "dev", lib.DEFAULT_COMMANDS), null);
	assert.ok(lib.commandFor("/a/X.CPP", "dev", lib.DEFAULT_COMMANDS));
});

test("user overrides win over defaults", () => {
	const map = lib.mergeCommands({ ".py": "pyx -p python3.14 {profile} {file}" });
	assert.equal(lib.commandFor("/a/x.py", "dev", map), "pyx --stats \"$s\" -p python3.14 dev '/a/x.py'");
	assert.ok(lib.commandFor("/a/x.go", "dev", map).startsWith("gox"));
});

test("wrapper quotes awkward paths", () => {
	const awkward = "/tmp/My Code/it's a \"test\" $HOME $&\\x.cpp";
	const out = execFileSync("/opt/homebrew/bin/fish", ["--no-config", "-c", "echo " + lib.fishQuote(awkward)]).toString();
	assert.equal(out, awkward + "\n");
	const cmd = lib.commandFor(awkward, "dev", lib.DEFAULT_COMMANDS);
	assert.ok(cmd.endsWith(lib.fishQuote(awkward)), `path mangled: ${cmd}`);
	const script = lib.wrapperScript(cmd, awkward, "dev");
	execFileSync("/opt/homebrew/bin/fish", ["--no-config", "-n", "-c", script]); // parses
	assert.ok(script.includes("runstat report $s --source " + lib.fishQuote(awkward) + " --profile dev"));
	assert.ok(script.includes("runstat wait-enter"));
});

test("kittyArgs opens a fullscreen window that quits with its last window", () => {
	const argv = lib.kittyArgs("/opt/homebrew/bin/kitty", "/a", "Run: x.cpp", "echo hi");
	assert.equal(argv[0], "/opt/homebrew/bin/kitty");
	assert.ok(argv.includes("--start-as=fullscreen"));
	assert.ok(argv.includes("macos_quit_when_last_window_closed=yes"));
	assert.deepEqual(argv.slice(-3), ["--login", "-c", "echo hi"]);
});

test("appBundleFrom finds the .app bundle", () => {
	assert.equal(lib.appBundleFrom("/Applications/Visual Studio Code.app/Contents/Resources/app"), "/Applications/Visual Studio Code.app");
	assert.equal(lib.appBundleFrom("/no/bundle/here"), null);
});

test("Ctrl+C stops the program but still shows the report and waits for Enter", () => {
	const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atelier-pty-"));
	const file = path.join(dir, "loop.py");
	fs.writeFileSync(file, 'import time\nprint("looping", flush=True)\ntime.sleep(30)\n');
	const script = lib.wrapperScript(lib.commandFor(file, "dev", lib.DEFAULT_COMMANDS), file, "dev");
	const out = execFileSync("python3", ["-I", path.join(__dirname, "pty_run.py"), script, "looping", "03"],
		{ env: { ...process.env, XDG_STATE_HOME: dir } }).toString();
	assert.match(out, /interrupted/, out);
	assert.ok(out.includes("\x1b[?25l"), "never reached the close wait: " + out);
	assert.match(out, /\[exit 0\]/, out);
});

test("closing the window mid-run leaves no processes and no stats file", () => {
	const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atelier-hup-"));
	const file = path.join(dir, "hangs_" + process.pid + ".py");
	fs.writeFileSync(file, 'import time\nprint("hanging", flush=True)\ntime.sleep(60)\n');
	// macOS mktemp -t ignores TMPDIR and uses the per-user temp dir: compare before/after.
	const statsFiles = () => new Set(fs.readdirSync(os.tmpdir()).filter(f => f.startsWith("atelier-run.")));
	const before = statsFiles();
	const script = lib.wrapperScript(lib.commandFor(file, "dev", lib.DEFAULT_COMMANDS), file, "dev");
	execFileSync("python3", ["-I", path.join(__dirname, "pty_run.py"), script, "hanging", "HUP", "10"],
		{ env: { ...process.env, XDG_STATE_HOME: dir } });
	execFileSync("sleep", ["1"]);
	let left = "";
	try { left = execFileSync("pgrep", ["-f", path.basename(file)]).toString(); } catch { /* none */ }
	assert.equal(left, "", "processes left: " + left);
	assert.deepEqual([...statsFiles()].filter(f => !before.has(f)), [], "stats file left behind");
});

test("keys typed at the close prompt are not echoed or masked", () => {
	const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atelier-keys-"));
	const file = path.join(dir, "hi.py");
	fs.writeFileSync(file, 'print("hi there")\n');
	const script = lib.wrapperScript(lib.commandFor(file, "dev", lib.DEFAULT_COMMANDS), file, "dev");
	const out = execFileSync("python3", ["-I", path.join(__dirname, "pty_run.py"), script, "CLOSE_WAIT", "78797a"],
		{ env: { ...process.env, XDG_STATE_HOME: dir } }).toString();
	const tail = out.slice(out.indexOf("\x1b[?25l"));
	assert.doesNotMatch(tail, /xyz|●|close/, tail);
	assert.match(out, /\[exit 0\]/, out);
});

test("buttons sit right after Ln/Col (100.5) and before Activitus Bar (100)", () => {
	const pkg = require("../package.json");
	const p = pkg.contributes.configuration.properties["atelierRun.priority"].default;
	assert.ok(p < 100.5 && p - lib.BUTTON_GAP > 100, `priority ${p}`);
});

test("shortcuts are contributed, scoped to runnable files, and shown in tooltips", () => {
	const pkg = require("../package.json");
	const kb = Object.fromEntries(pkg.contributes.keybindings.map(k => [k.command, k]));
	assert.equal(kb["atelierRun.run"].mac, "ctrl+alt+r");
	assert.equal(kb["atelierRun.fast"].mac, "ctrl+alt+shift+r");
	for (const k of Object.values(kb)) {
		assert.match(k.when, /editorTextFocus/);
		assert.match(k.when, /resourceExtname/);
	}
	assert.match(lib.TOOLTIPS.run, /⌃⌥R/);
	assert.match(lib.TOOLTIPS.fast, /⌃⌥⇧R/);
});

test("shortcut scope covers every mapped extension", () => {
	const when = require("../package.json").contributes.keybindings[0].when;
	const re = new RegExp(when.match(/=~ \/(.*)\/i$/)[1], "i");
	for (const ext of Object.keys(lib.DEFAULT_COMMANDS)) assert.match(ext, re, ext);
	assert.doesNotMatch(".h", re);
});

// ---- tode -------------------------------------------------------------------

test("kittySockets keeps live kitty-<pid> sockets only", () => {
	const names = ["kitty-101", "kitty-202", "kitty", "kitty-x1", "other-303", "kitty-303.lock"];
	const got = lib.kittySockets("/T", names, pid => pid === 202);
	assert.deepEqual(got, ["/T/kitty-202"]);
});

const lsOf = windows => [{ is_focused: true, tabs: [{ is_focused: true, windows }] }];

test("todeWindow prefers the focused tode window", () => {
	const ls = lsOf([
		{ id: 1, is_focused: false, is_active: true, user_vars: { in_tode: "1" } },
		{ id: 2, is_focused: true, is_active: false, user_vars: { in_tode: "1" } },
		{ id: 3, is_focused: false, user_vars: {} },
	]);
	assert.equal(lib.todeWindow(ls), 2);
});

test("todeWindow recognises panes tode opened itself, by command line", () => {
	const ls = lsOf([
		{ id: 7, cmdline: ["/opt/homebrew/bin/fish"], foreground_processes: [{ cmdline: ["vim"] }] },
		{ id: 8, cmdline: ["/Users/u/.local/lib/tode/node_modules/x/Electron Helper", "/Users/u/.local/lib/tode/dist/main.js", "--window"] },
	]);
	assert.equal(lib.todeWindow(ls), 8);
	const fg = lsOf([{ id: 9, cmdline: ["fish"], foreground_processes: [{ cmdline: ["node", "/Users/u/.local/lib/tode/dist/main.js"] }] }]);
	assert.equal(lib.todeWindow(fg), 9);
});

test("todeWindow is null without tode", () => {
	assert.equal(lib.todeWindow(lsOf([{ id: 1, cmdline: ["fish"], user_vars: {} }])), null);
	assert.equal(lib.todeWindow([]), null);
});

test("kittenLaunchArgs opens a half-height pane under the tode window by default", () => {
	const a = lib.kittenLaunchArgs("/T/kitty-5", 8, "below", "/src", "Run: a.py", "echo hi");
	assert.deepEqual(a.slice(0, 4), ["@", "--to", "unix:/T/kitty-5", "launch"]);
	for (const x of ["--type=window", "--location=hsplit", "--bias=50"]) assert.ok(a.includes(x), x);
	assert.equal(a[a.indexOf("--next-to") + 1], "id:8");
	assert.equal(a[a.indexOf("--cwd") + 1], "/src");
	assert.deepEqual(a.slice(-4), ["/opt/homebrew/bin/fish", "--login", "-c", "echo hi"]);
	assert.ok(lib.kittenLaunchArgs("/s", 8, "right", "/", "t", "x").includes("--location=vsplit"));
	assert.ok(lib.kittenLaunchArgs("/s", 8, "bogus", "/", "t", "x").includes("--location=hsplit"));
});

test("kittenLaunchArgs opens a tab in tode's OS window", () => {
	const a = lib.kittenLaunchArgs("/s", 8, "tab", "/", "t", "x");
	assert.ok(a.includes("--type=tab"));
	assert.equal(a[a.indexOf("--match") + 1], "window_id:8");
	assert.ok(!a.includes("--next-to"));
});

test("layout, close and kitten path helpers", () => {
	assert.deepEqual(lib.kittenLayoutArgs("/s", 8), ["@", "--to", "unix:/s", "goto-layout", "--match", "window_id:8", "splits"]);
	assert.deepEqual(lib.kittenCloseArgs("/s", "12"), ["@", "--to", "unix:/s", "close-window", "--match", "id:12", "--ignore-no-match"]);
	assert.equal(lib.kittenPath("/opt/homebrew/bin/kitty"), "/opt/homebrew/bin/kitten");
});

test("atelierRun.tode setting lists every placement", () => {
	const prop = require("../package.json").contributes.configuration.properties["atelierRun.tode"];
	assert.deepEqual(prop.enum, [...Object.keys(lib.TODE_PLACEMENTS), "window"]);
	assert.equal(prop.default, "below");
});

test("wrapperScript hides kitty's pane border only when asked, and always restores it", () => {
	const plain = lib.wrapperScript("true", "/a/x.py", "dev");
	assert.ok(!plain.includes("set-colors"));
	const s = lib.wrapperScript("true", "/a/x.py", "dev", { hideBorders: true }).split("\n");
	assert.equal(s[1], lib.HIDE_BORDERS, "hidden right after job control is set up");
	assert.equal(s.at(-1), lib.RESTORE_BORDERS, "restored after the report");
	assert.ok(s.find(l => l.startsWith("function __atelier_run_cleanup")).includes(lib.RESTORE_BORDERS), "restored when the pane is closed mid-run");
});
