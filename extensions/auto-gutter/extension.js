// Switches editor.lineDecorationsWidth (user settings) between the git gutter
// bar width and 0, so the gutter column only exists while a visible editor has
// git change bars to draw.
//
// VS Code reads lineDecorationsWidth but never declares it, which made the
// settings API refuse to write it and settings.json flag it as "Unknown
// Configuration Setting". package.json declares it, so both work normally.
//
// Git's gutter compares the buffer with the index (and the index with HEAD),
// so a file "uses" the gutter when it is tracked and either git reports it as
// changed or it has unsaved edits. Untracked and ignored files get no bars.
const vscode = require("vscode");

const UNTRACKED = 7; // git API Status.UNTRACKED
const IGNORED = 8;   // git API Status.IGNORED
const KEY = "editor.lineDecorationsWidth";

let git;
let timer;
let pending = Promise.resolve();

function schedule() {
	clearTimeout(timer);
	timer = setTimeout(update, 150);
}

function gutterBarsEnabled() {
	const mode = vscode.workspace.getConfiguration("scm").get("diffDecorations", "all");
	return mode === "all" || mode === "gutter";
}

function barWidth() {
	const width = vscode.workspace.getConfiguration("scm").get("diffDecorationsGutterWidth", 3);
	return Number.isFinite(width) && width > 0 ? width : 3;
}

async function usesGutter(doc) {
	if (doc.uri.scheme !== "file") return false;
	const repo = git && git.getRepository(doc.uri);
	if (!repo) return false;

	const fsPath = doc.uri.fsPath;
	const s = repo.state;
	const all = [...s.workingTreeChanges, ...s.indexChanges, ...(s.untrackedChanges || [])];
	const mine = all.filter(c => c.uri.fsPath === fsPath);
	if (mine.some(c => c.status === UNTRACKED || c.status === IGNORED)) return false;
	if (mine.length > 0) return true;

	if (!doc.isDirty) return false;
	try {
		const ignored = await repo.checkIgnore([fsPath]);
		return ignored.size === 0;
	} catch {
		return true;
	}
}

async function update() {
	// User settings are shared by every window; let only the focused one decide.
	if (!vscode.window.state.focused) return;

	let needed = false;
	if (gutterBarsEnabled()) {
		for (const editor of vscode.window.visibleTextEditors) {
			if (await usesGutter(editor.document)) { needed = true; break; }
		}
	}

	await writeWidth(needed ? barWidth() : 0);
}

function writeWidth(want) {
	// Serialize writes so two updates never interleave.
	pending = pending.then(async () => {
		const config = vscode.workspace.getConfiguration();
		const current = config.inspect(KEY);
		if (current && current.globalValue === want) return;
		await config.update(KEY, want, vscode.ConfigurationTarget.Global);
	}).catch(err => {
		// Fails while settings.json is open with unsaved changes or has errors;
		// the next update tries again.
		console.error("[atelier-auto-gutter]", err && err.message);
	});
	return pending;
}

async function activate(context) {
	// Git is disabled in Restricted Mode; then nothing draws bars and the column stays hidden.
	const ext = vscode.extensions.getExtension("vscode.git");
	let exports;
	try {
		exports = ext && (ext.isActive ? ext.exports : await ext.activate());
	} catch {}
	if (exports && exports.enabled !== false) {
		git = exports.getAPI(1);
		const watch = repo => context.subscriptions.push(repo.state.onDidChange(schedule));
		git.repositories.forEach(watch);
		context.subscriptions.push(
			git.onDidOpenRepository(repo => { watch(repo); schedule(); }),
			git.onDidCloseRepository(schedule),
			git.onDidChangeState(schedule),
		);
	}

	context.subscriptions.push(
		vscode.window.onDidChangeVisibleTextEditors(schedule),
		vscode.window.onDidChangeActiveTextEditor(schedule),
		vscode.window.onDidChangeWindowState(schedule),
		vscode.workspace.onDidChangeTextDocument(e => { if (e.contentChanges.length) schedule(); }),
		vscode.workspace.onDidSaveTextDocument(schedule),
		vscode.workspace.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration("scm.diffDecorations") || e.affectsConfiguration("scm.diffDecorationsGutterWidth")) schedule();
		}),
		{ dispose: () => clearTimeout(timer) },
	);
	schedule();
}

function deactivate() {}

module.exports = { activate, deactivate };
