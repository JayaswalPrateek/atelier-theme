// Atelier Run: status bar buttons that run the active file in a full-screen kitty window
// through the per-language fish commands, show runstat's report, and come back to VS Code.
// Inside tode (VS Code drawn in a kitty window) the run opens as a pane of that window.
const vscode = require("vscode");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFile } = require("child_process");
const lib = require("./lib.js");

const PROFILES = { "atelierRun.run": "dev", "atelierRun.fast": "fast" };

let items = [];
let current = null; // the kitty process of the run in progress
let currentPane = null; // inside tode: { socket, id } of the kitty window of the run

function config() {
	const c = vscode.workspace.getConfiguration("atelierRun");
	return {
		commands: lib.mergeCommands(c.get("commands")),
		kitty: c.get("kitty") || "/opt/homebrew/bin/kitty",
		tode: c.get("tode") || "below",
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

	const script = lib.wrapperScript(cmd, file, profile);
	if (inTode() && config().tode !== "window") {
		// a tab has no neighbour, so only panes need the border line hidden
		const paneScript = lib.wrapperScript(cmd, file, profile, { hideBorders: config().tode !== "tab" });
		if (await runInTode(kitty, path.dirname(file), `Run: ${path.basename(file)}`, paneScript)) return;
	}

	// Every click is a clean re-run: close the previous window first.
	if (current) {
		const old = current;
		current = null;
		old.kill("SIGTERM");
	}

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

// ---- tode ---------------------------------------------------------------------

function inTode() {
	return Boolean(vscode.extensions.getExtension(lib.TODE_BRIDGE));
}

function kitten(kitty, args) {
	return new Promise((resolve, reject) => {
		execFile(lib.kittenPath(kitty), args, { timeout: 5000 }, (err, stdout, stderr) =>
			err ? reject(new Error((stderr || err.message).trim())) : resolve(stdout));
	});
}

const alive = pid => {
	try { process.kill(pid, 0); return true; } catch { return false; }
};

// The kitty socket and window that show this tode window, or null.
async function findTodeWindow(kitty) {
	const dir = os.tmpdir();
	let names = [];
	try { names = fs.readdirSync(dir); } catch { return null; }
	for (const socket of lib.kittySockets(dir, names, alive)) {
		try {
			const id = lib.todeWindow(JSON.parse(await kitten(kitty, ["@", "--to", `unix:${socket}`, "ls"])));
			if (id !== null) return { socket, id };
		} catch { /* a stale or foreign socket: try the next */ }
	}
	return null;
}

let warnedNoSocket = false;

// Opens the run as a pane next to tode. False when that isn't possible, so the
// caller falls back to a full-screen kitty window.
async function runInTode(kitty, dir, title, script) {
	const { tode: placement } = config();
	const where = await findTodeWindow(kitty);
	if (!where) {
		if (!warnedNoSocket) {
			warnedNoSocket = true;
			vscode.window.showWarningMessage("Atelier Run: kitty's remote control socket isn't reachable, so this run opens in its own window. Add \"listen_on unix:kitty\" to kitty.conf and restart kitty to run inside tode.");
		}
		return false;
	}
	if (currentPane) {
		const old = currentPane;
		currentPane = null;
		await kitten(kitty, lib.kittenCloseArgs(old.socket, old.id)).catch(() => {});
	}
	try {
		if (placement !== "tab") await kitten(kitty, lib.kittenLayoutArgs(where.socket, where.id));
		const id = (await kitten(kitty, lib.kittenLaunchArgs(where.socket, where.id, placement, dir, title, script))).trim();
		currentPane = { socket: where.socket, id };
	} catch (err) {
		vscode.window.showErrorMessage(`Atelier Run: kitty didn't open the pane (${err.message}).`);
	}
	return true; // handled either way: never also open a second window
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
	if (currentPane) execFile(lib.kittenPath(config().kitty), lib.kittenCloseArgs(currentPane.socket, currentPane.id), () => {});
}

module.exports = { activate, deactivate };
