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
	assert.ok(script.includes("read"));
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
