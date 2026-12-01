// Atelier Run: status bar buttons that run the active file in a full-screen kitty window
// through the per-language fish commands, show runstat's report, and come back to VS Code.
const vscode = require("vscode");
const path = require("path");
const { spawn } = require("child_process");
const lib = require("./lib.js");

const PROFILES = { "atelierRun.run": "dev", "atelierRun.fast": "fast" };

let items = [];
let current = null; // the kitty process of the run in progress

function config() {
	const c = vscode.workspace.getConfiguration("atelierRun");
	return {
		commands: lib.mergeCommands(c.get("commands")),
		kitty: c.get("kitty") || "/opt/homebrew/bin/kitty",
		priority: c.get("priority"),
	};
}

function createItems() {
	items.forEach(i => i.dispose());
	const { priority } = config();
	const mk = (id, icon, tooltip, prio) => {
		const item = vscode.window.createStatusBarItem(id, vscode.StatusBarAlignment.Right, prio);
		item.name = id === "atelierRun.run" ? "Atelier Run" : "Atelier Run Optimized";
		item.text = `$(${icon})`;
		item.tooltip = tooltip;
		item.command = id;
		return item;
	};
	// On the right side, higher priority sits further left: play, then rocket, between
	// Ln/Col (100.5) and everything at 100 or below.
	items = [
		mk("atelierRun.run", "play", lib.TOOLTIPS.run, priority),
		mk("atelierRun.fast", "rocket", lib.TOOLTIPS.fast, priority - lib.BUTTON_GAP),
	];
	refresh();
}

function refresh() {
	const doc = vscode.window.activeTextEditor?.document;
	const ok = doc && doc.uri.scheme === "file" && lib.commandFor(doc.uri.fsPath, "dev", config().commands) !== null;
	items.forEach(i => (ok ? i.show() : i.hide()));
}

async function runActive(profile) {
	const doc = vscode.window.activeTextEditor?.document;
	if (!doc) return;
	if (doc.isUntitled || doc.uri.scheme !== "file") {
		vscode.window.showWarningMessage("Atelier Run: save the file first.");
		return;
	}
	const { commands, kitty } = config();
	const file = doc.uri.fsPath;
	const cmd = lib.commandFor(file, profile, commands);
	if (!cmd) {
		vscode.window.showInformationMessage(`Atelier Run: no command for ${path.extname(file) || "this file"}.`);
		return;
	}
	if (doc.isDirty && !(await doc.save())) return;

	// Every click is a clean re-run: close the previous window first.
	if (current) {
		const old = current;
		current = null;
		old.kill("SIGTERM");
	}

	const script = lib.wrapperScript(cmd, file, profile);
	const [bin, ...args] = lib.kittyArgs(kitty, path.dirname(file), `Run: ${path.basename(file)}`, script);
	let child;
	try {
		child = spawn(bin, args, { detached: true, stdio: "ignore" });
	} catch (err) {
		vscode.window.showErrorMessage(`Atelier Run: could not start kitty (${err.message}).`);
		return;
	}
	child.on("error", err => vscode.window.showErrorMessage(`Atelier Run: could not start kitty (${err.message}).`));
	child.on("exit", () => {
		if (current !== child) return; // replaced by a re-run: don't steal focus
		current = null;
		const app = lib.appBundleFrom(vscode.env.appRoot);
		if (app) spawn("open", ["-a", app], { detached: true, stdio: "ignore" }).unref();
	});
	child.unref();
	current = child;
}

function activate(context) {
	createItems();
	context.subscriptions.push(
		vscode.commands.registerCommand("atelierRun.run", () => runActive(PROFILES["atelierRun.run"])),
		vscode.commands.registerCommand("atelierRun.fast", () => runActive(PROFILES["atelierRun.fast"])),
		vscode.window.onDidChangeActiveTextEditor(refresh),
		vscode.workspace.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration("atelierRun")) createItems();
		}),
		{ dispose: () => items.forEach(i => i.dispose()) },
	);
}

function deactivate() {
	if (current) current.kill("SIGTERM");
}

module.exports = { activate, deactivate };
