// Switches editor.lineDecorationsWidth (user settings) between the git gutter
// bar width and 0, so the gutter column only exists while a visible editor has
// git change bars to draw.
//
// lineDecorationsWidth is not a registered setting, so the configuration API
// refuses to write it ("not a registered configuration"). The editor still
// reads it from settings.json, so the extension edits that file directly.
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
let settingsUri;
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

// Finds the value of a top-level key in JSONC text, skipping strings and
// comments, so the same key inside a "[language]" block is left alone.
function findValue(text, key) {
	const colon = /\s*:\s*/y;
	const value = /-?\d+(?:\.\d+)?|"(?:[^"\\]|\\.)*"|true|false|null/y;
	let depth = 0;
	for (let i = 0; i < text.length;) {
		const c = text[i];
		if (c === "/" && text[i + 1] === "/") {
			const end = text.indexOf("\n", i);
			if (end < 0) break;
			i = end + 1;
		} else if (c === "/" && text[i + 1] === "*") {
			const end = text.indexOf("*/", i + 2);
			if (end < 0) break;
			i = end + 2;
		} else if (c === '"') {
			let j = i + 1;
			while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
			const name = text.slice(i + 1, j);
			i = j + 1;
			if (depth !== 1 || name !== key) continue;
			colon.lastIndex = i;
			if (!colon.test(text)) continue;
			value.lastIndex = colon.lastIndex;
			const m = value.exec(text);
			if (m) return { start: m.index, end: m.index + m[0].length, raw: m[0] };
		} else {
			if (c === "{" || c === "[") depth++;
			else if (c === "}" || c === "]") depth--;
			i++;
		}
	}
	return null;
}

function setValue(text, key, want) {
	const found = findValue(text, key);
	if (found) return text.slice(0, found.start) + want + text.slice(found.end);

	const brace = text.indexOf("{");
	if (brace < 0) return `{\n\t"${key}": ${want}\n}\n`;
	const indent = (/\n([ \t]+)\S/.exec(text.slice(brace)) || [, "\t"])[1];
	const empty = text.slice(brace + 1).trimStart().startsWith("}");
	return text.slice(0, brace + 1) + `\n${indent}"${key}": ${want}${empty ? "" : ","}` + text.slice(brace + 1);
}

function writeWidth(want) {
	// Serialize read-modify-write cycles so two updates never interleave.
	pending = pending.then(async () => {
		if (!settingsUri) return;
		// Writing under an open, unsaved settings.json would cause a save conflict.
		const open = vscode.workspace.textDocuments.find(d => d.uri.path === settingsUri.path);
		if (open && open.isDirty) return;

		let text = "";
		try {
			text = new TextDecoder().decode(await vscode.workspace.fs.readFile(settingsUri));
		} catch {}
		const found = findValue(text, KEY);
		if (found && Number(found.raw) === want) return;
		await vscode.workspace.fs.writeFile(settingsUri, new TextEncoder().encode(setValue(text, KEY, want)));
	}).catch(err => console.error("[atelier-auto-gutter]", err));
	return pending;
}

async function activate(context) {
	// globalStorageUri is <User or profile folder>/globalStorage/<extension id>.
	const storage = context.globalStorageUri;
	const folder = storage.path.split("/").slice(0, -2).join("/");
	settingsUri = storage.with({ path: `${folder}/settings.json` });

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
