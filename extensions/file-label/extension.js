// Status bar items for setups that hide the tab bar and the title bar:
//   - the active editor's name, the way the editor title shows it with
//     `workbench.editor.showTabs: "single"`
//   - lines added / removed in the active file since the last commit
//   - the workspace (project) name, which the hidden title bar used to show
//
// Extensions can't read the decorations VS Code draws on labels, so the ones
// a tab gets are rebuilt here from the same sources VS Code uses, merged the
// same way (see DecorationsService in the VS Code source):
//   - Git:       weight 10 (every extension decoration gets 10), badge = status letter
//   - Text file: weight 0, red + strike-through when deleted on disk, lock when read-only
// Highest weight first; the color is the first one set; badges join with ", ",
// unless one of them is an icon, which then replaces them all.
// Problem counts are left out on purpose: the status bar already shows them.
//
// The name and the badge are two items so a custom CSS rule can italicize or
// strike through the name only, like VS Code does. The name item's
// accessibility label ends in " (preview)" / " (deleted)" for those rules.
const vscode = require("vscode");
const fs = require("fs");
const { countLineChanges } = require("./diff");

// git extension API Status values
const S = {
	INDEX_MODIFIED: 0, INDEX_ADDED: 1, INDEX_DELETED: 2, INDEX_RENAMED: 3, INDEX_COPIED: 4,
	MODIFIED: 5, DELETED: 6, UNTRACKED: 7, IGNORED: 8, INTENT_TO_ADD: 9, INTENT_TO_RENAME: 10,
	TYPE_CHANGED: 11, ADDED_BY_US: 12, ADDED_BY_THEM: 13, DELETED_BY_US: 14, DELETED_BY_THEM: 15,
	BOTH_ADDED: 16, BOTH_DELETED: 17, BOTH_MODIFIED: 18,
};

// Same letters, colors and tooltips as the built-in git extension.
function gitDecoration(status) {
	const c = (id) => new vscode.ThemeColor(`gitDecoration.${id}ResourceForeground`);
	switch (status) {
		case S.INDEX_MODIFIED: return { letter: "M", color: c("stageModified"), tooltip: "Index Modified" };
		case S.MODIFIED: return { letter: "M", color: c("modified"), tooltip: "Modified" };
		case S.TYPE_CHANGED: return { letter: "T", color: c("modified"), tooltip: "Type Changed" };
		case S.INDEX_ADDED: return { letter: "A", color: c("added"), tooltip: "Index Added" };
		case S.INTENT_TO_ADD: return { letter: "A", color: c("added"), tooltip: "Intent to Add" };
		case S.INDEX_DELETED: return { letter: "D", color: c("stageDeleted"), tooltip: "Index Deleted" };
		case S.DELETED: return { letter: "D", color: c("deleted"), tooltip: "Deleted" };
		case S.INDEX_RENAMED: return { letter: "R", color: c("renamed"), tooltip: "Index Renamed" };
		case S.INTENT_TO_RENAME: return { letter: "R", color: c("renamed"), tooltip: "Intent to Rename" };
		case S.INDEX_COPIED: return { letter: "C", color: c("renamed"), tooltip: "Index Copied" };
		case S.UNTRACKED: return { letter: "U", color: c("untracked"), tooltip: "Untracked" };
		case S.IGNORED: return { letter: "I", color: c("ignored"), tooltip: "Ignored" };
		case S.BOTH_DELETED: return { letter: "!", color: c("conflicting"), tooltip: "Conflict: Both Deleted" };
		case S.ADDED_BY_US: return { letter: "!", color: c("conflicting"), tooltip: "Conflict: Added By Us" };
		case S.DELETED_BY_THEM: return { letter: "!", color: c("conflicting"), tooltip: "Conflict: Deleted By Them" };
		case S.ADDED_BY_THEM: return { letter: "!", color: c("conflicting"), tooltip: "Conflict: Added By Them" };
		case S.DELETED_BY_US: return { letter: "!", color: c("conflicting"), tooltip: "Conflict: Deleted By Us" };
		case S.BOTH_ADDED: return { letter: "!", color: c("conflicting"), tooltip: "Conflict: Both Added" };
		case S.BOTH_MODIFIED: return { letter: "!", color: c("conflicting"), tooltip: "Conflict: Both Modified" };
		default: return undefined;
	}
}

let git;
let nameItem;
let badgeItem;
let addedItem;
let removedItem;
let workspaceItem;
let watcher;
let watchedKey;
let timer;
let generation = 0;

function schedule() {
	clearTimeout(timer);
	timer = setTimeout(update, 30);
}

// The resource a tab label takes its decorations from (for a diff, the right side).
function tabResource(input) {
	if (input instanceof vscode.TabInputText) return input.uri;
	if (input instanceof vscode.TabInputTextDiff) return input.modified;
	if (input instanceof vscode.TabInputCustom) return input.uri;
	if (input instanceof vscode.TabInputNotebook) return input.uri;
	if (input instanceof vscode.TabInputNotebookDiff) return input.modified;
	return undefined;
}

// The git status VS Code decorates the file with, or undefined if unchanged.
function gitStatus(repo, uri) {
	// VS Code fills its map from these groups in this order; later ones win.
	const s = repo.state;
	const groups = [s.indexChanges, s.untrackedChanges || [], s.workingTreeChanges, s.mergeChanges || []];
	let found;
	for (const group of groups) {
		for (const change of group) {
			const renamed = change.status === S.INDEX_RENAMED || change.status === S.INTENT_TO_RENAME;
			if (change.originalUri.fsPath === uri.fsPath || (renamed && change.uri.fsPath === uri.fsPath)) {
				found = change.status;
			}
		}
	}
	return found;
}

async function gitDecorations(uri) {
	if (!git || uri.scheme !== "file") return [];
	if (vscode.workspace.getConfiguration("git", uri).get("decorations.enabled") === false) return [];
	const repo = git.getRepository(uri);
	if (!repo) return [];

	const found = gitStatus(repo, uri);
	if (found !== undefined) {
		const d = gitDecoration(found);
		return d ? [{ weight: 10, ...d }] : [];
	}

	// Ignored files come from a second git provider: color only.
	try {
		const ignored = await repo.checkIgnore([uri.fsPath]);
		if (ignored.size > 0) return [{ weight: 10, color: new vscode.ThemeColor("gitDecoration.ignoredResourceForeground") }];
	} catch {}
	return [];
}

function matchesGlobs(globs, uri) {
	if (!globs || typeof globs !== "object") return false;
	const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
	if (!doc) return false;
	return Object.entries(globs).some(([pattern, on]) => on && vscode.languages.match({ pattern }, doc) > 0);
}

// Deleted on disk / read-only, like the text file working copy decorations.
async function fileStateDecoration(uri) {
	if (uri.scheme === "untitled") return undefined;
	let exists = true;
	try {
		await vscode.workspace.fs.stat(uri);
	} catch {
		exists = false;
	}

	const files = vscode.workspace.getConfiguration("files", uri);
	let readonly = vscode.workspace.fs.isWritableFileSystem(uri.scheme) === false;
	if (!readonly && matchesGlobs(files.get("readonlyInclude"), uri) && !matchesGlobs(files.get("readonlyExclude"), uri)) {
		readonly = true;
	}
	if (!readonly && exists && uri.scheme === "file" && files.get("readonlyFromPermissions")) {
		try {
			await fs.promises.access(uri.fsPath, fs.constants.W_OK);
		} catch {
			readonly = true;
		}
	}

	const red = new vscode.ThemeColor("list.errorForeground");
	const lock = { icon: "lock-small" };
	if (readonly && !exists) return { weight: 0, color: red, letter: lock, strikethrough: true, tooltip: "Deleted, Read-only" };
	if (readonly) return { weight: 0, letter: lock, tooltip: "Read-only" };
	if (!exists) return { weight: 0, color: red, strikethrough: true, tooltip: "Deleted" };
	return undefined;
}

function merge(decorations) {
	const list = decorations.filter(Boolean).sort((a, b) => b.weight - a.weight);
	if (list.length === 0) return undefined;
	const color = list.find((d) => d.color)?.color;
	const icon = list.find((d) => d.letter && typeof d.letter === "object")?.letter;
	const letters = list.filter((d) => typeof d.letter === "string" && d.letter).map((d) => d.letter);
	const badge = icon ? `$(${icon.icon})` : letters.join(", ");
	const tooltip = list.filter((d) => d.tooltip).map((d) => d.tooltip).join(" • ");
	return { color, badge, tooltip, strikethrough: list.some((d) => d.strikethrough) };
}

function hoverTitle(tab, uri) {
	let title = tab.label;
	if (uri) {
		const path = uri.scheme === "file" ? uri.fsPath : uri.toString(true);
		const home = process.env.HOME;
		title = home && uri.scheme === "file" && path.startsWith(home + "/") ? "~" + path.slice(home.length) : path;
	}
	return title;
}

function escapeMarkdown(text) {
	return text.replace(/[\\`*_{}[\]()#+\-.!<>|~]/g, "\\$&");
}

function watch(uri) {
	const key = uri && uri.scheme === "file" ? uri.fsPath : undefined;
	if (key === watchedKey) return;
	watcher?.dispose();
	watcher = undefined;
	watchedKey = key;
	if (!key) return;
	const dir = vscode.Uri.joinPath(uri, "..");
	const base = uri.path.slice(uri.path.lastIndexOf("/") + 1);
	watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(dir, base));
	watcher.onDidCreate(schedule);
	watcher.onDidDelete(schedule);
	watcher.onDidChange(schedule);
}

async function update() {
	const run = ++generation;
	const tab = vscode.window.tabGroups.activeTabGroup?.activeTab;
	scheduleChanges(0);
	if (!tab) {
		watch(undefined);
		nameItem.hide();
		badgeItem.hide();
		return;
	}

	const uri = tabResource(tab.input);
	watch(uri);

	const editorConfig = vscode.workspace.getConfiguration("workbench.editor");
	const showColors = editorConfig.get("decorations.colors") !== false;
	const showBadges = editorConfig.get("decorations.badges") !== false;

	let deco;
	if (uri) {
		const [gitDecos, fileState] = await Promise.all([gitDecorations(uri), fileStateDecoration(uri)]);
		if (run !== generation) return; // a newer update started meanwhile
		deco = merge([...gitDecos, fileState]);
	}

	// No decoration: inherit statusBar.foreground like the items around it.
	const plain = undefined;
	const color = showColors && deco?.color ? deco.color : plain;

	const title = hoverTitle(tab, uri);
	const tooltip = new vscode.MarkdownString("", true);
	tooltip.isTrusted = { enabledCommands: ["workbench.action.openSettings"] };
	tooltip.appendText(title);
	if (tab.isPreview) {
		tooltip.appendMarkdown(' (_preview_ [$(gear)](command:workbench.action.openSettings?%5B%22workbench.editor.enablePreview%22%5D "Configure Preview Mode"))');
	}
	if (deco?.tooltip) tooltip.appendMarkdown(` • ${escapeMarkdown(deco.tooltip)}`);

	const states = [];
	if (tab.isPreview) states.push("preview");
	if (deco?.strikethrough) states.push("deleted");

	// "$(" would be read as an icon; label text never contains icons.
	nameItem.text = tab.label.replace(/\$\(/g, "$\u200b(");
	nameItem.color = color;
	nameItem.tooltip = tooltip;
	nameItem.accessibilityInformation = {
		// The custom CSS matches the "(preview)" / "deleted)" endings.
		label: states.length ? `${tab.label} (${states.join(", ")})` : tab.label,
		role: "button",
	};
	nameItem.show();

	if (showBadges && deco?.badge) {
		badgeItem.text = deco.badge;
		badgeItem.color = deco.color ?? plain;
		badgeItem.tooltip = tooltip;
		badgeItem.accessibilityInformation = { label: deco.tooltip || deco.badge, role: "button" };
		badgeItem.show();
	} else {
		badgeItem.hide();
	}
}

// ---- Lines added / removed since the last commit ---------------------------
// Compares the editor's current text (unsaved edits included) with the file
// at HEAD, counted like `git diff --numstat HEAD`. New files count as all added.

let changesTimer;
let changesRun = 0;
const headCache = new Map(); // fsPath -> { commit, text }

function scheduleChanges(delay) {
	clearTimeout(changesTimer);
	changesTimer = setTimeout(updateChanges, delay);
}

async function headText(repo, uri) {
	const commit = repo.state.HEAD?.commit;
	if (!commit) return undefined;
	const cached = headCache.get(uri.fsPath);
	if (cached && cached.commit === commit) return cached.text;
	let text;
	try {
		text = await repo.show(commit, uri.fsPath);
	} catch {
		text = undefined; // not in HEAD
	}
	headCache.set(uri.fsPath, { commit, text });
	return text;
}

async function updateChanges() {
	const run = ++changesRun;
	const hide = () => {
		addedItem.hide();
		removedItem.hide();
	};
	const tab = vscode.window.tabGroups.activeTabGroup?.activeTab;
	const uri = tab && tabResource(tab.input);
	if (!git || !uri || uri.scheme !== "file") return hide();
	const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
	if (!doc || doc.lineCount > 100000) return hide();
	const repo = git.getRepository(uri);
	if (!repo) return hide();

	const status = gitStatus(repo, uri);
	if (status === S.IGNORED) return hide();
	let base = await headText(repo, uri);
	if (run !== changesRun) return;
	if (base === undefined) {
		// Not committed yet: count it all as added, unless git ignores it.
		try {
			if ((await repo.checkIgnore([uri.fsPath])).size > 0) return hide();
		} catch {}
		if (run !== changesRun) return;
		base = "";
	}

	const counts = countLineChanges(base, doc.getText());
	if (!counts || (counts.added === 0 && counts.removed === 0)) return hide();
	const tooltip =
		`${counts.added} line${counts.added === 1 ? "" : "s"} added, ` +
		`${counts.removed} removed since the last commit (unsaved edits included). Click to open changes.`;
	for (const [item, n, text] of [
		[addedItem, counts.added, `+${counts.added}`],
		[removedItem, counts.removed, `−${counts.removed}`],
	]) {
		if (n === 0) {
			item.hide();
			continue;
		}
		item.text = text;
		item.tooltip = tooltip;
		item.show();
	}
}

// ---- Workspace name -----------------------------------------------------

function updateWorkspace() {
	const name = vscode.workspace.name;
	if (!name) {
		workspaceItem.hide();
		return;
	}
	const home = process.env.HOME;
	const paths = (vscode.workspace.workspaceFolders || []).map((f) => {
		const p = f.uri.scheme === "file" ? f.uri.fsPath : f.uri.toString(true);
		return home && p.startsWith(home + "/") ? "~" + p.slice(home.length) : p;
	});
	workspaceItem.text = name.replace(/\$\(/g, "$​(");
	workspaceItem.tooltip = `${paths.join("\n") || name}\nClick to open a recent folder or workspace.`;
	workspaceItem.show();
}

async function connectGit(context) {
	const ext = vscode.extensions.getExtension("vscode.git");
	let exports;
	try {
		exports = ext && (ext.isActive ? ext.exports : await ext.activate());
	} catch {}
	if (!exports || exports.enabled === false) return;
	git = exports.getAPI(1);
	const watchRepo = (repo) => context.subscriptions.push(repo.state.onDidChange(schedule));
	git.repositories.forEach(watchRepo);
	context.subscriptions.push(
		git.onDidOpenRepository((repo) => { watchRepo(repo); schedule(); }),
		git.onDidCloseRepository(schedule),
		git.onDidChangeState(schedule),
	);
	schedule();
}

function activate(context) {
	// Right side, higher sits further left. Ln/Col is 100.5, so these two land
	// just left of it, name first.
	nameItem = vscode.window.createStatusBarItem("name", vscode.StatusBarAlignment.Right, 100.5002);
	nameItem.name = "File Name";
	nameItem.command = "workbench.action.quickOpen";
	badgeItem = vscode.window.createStatusBarItem("badge", vscode.StatusBarAlignment.Right, 100.5001);
	badgeItem.name = "File Decorations";
	badgeItem.command = "workbench.action.quickOpen";

	// Just right of Ln/Col.
	const added = new vscode.ThemeColor("gitDecoration.addedResourceForeground");
	const removed = new vscode.ThemeColor("gitDecoration.deletedResourceForeground");
	addedItem = vscode.window.createStatusBarItem("added", vscode.StatusBarAlignment.Right, 100.4999);
	addedItem.name = "Lines Added";
	addedItem.color = added;
	addedItem.command = "git.openChange";
	removedItem = vscode.window.createStatusBarItem("removed", vscode.StatusBarAlignment.Right, 100.4998);
	removedItem.name = "Lines Removed";
	removedItem.color = removed;
	removedItem.command = "git.openChange";

	// Left side, just before the source control branch (priority 10000).
	workspaceItem = vscode.window.createStatusBarItem("workspace", vscode.StatusBarAlignment.Left, 10000.5);
	workspaceItem.name = "Workspace Name";
	workspaceItem.command = "workbench.action.openRecent";
	updateWorkspace();

	context.subscriptions.push(
		nameItem,
		badgeItem,
		addedItem,
		removedItem,
		workspaceItem,
		vscode.workspace.onDidChangeWorkspaceFolders(updateWorkspace),
		vscode.workspace.onDidChangeTextDocument((e) => {
			const tab = vscode.window.tabGroups.activeTabGroup?.activeTab;
			const uri = tab && tabResource(tab.input);
			if (uri && e.document.uri.toString() === uri.toString()) scheduleChanges(300);
		}),
		vscode.window.tabGroups.onDidChangeTabs(schedule),
		vscode.window.tabGroups.onDidChangeTabGroups(schedule),
		vscode.window.onDidChangeWindowState(schedule),
		vscode.workspace.onDidChangeConfiguration((e) => {
			if (["workbench.editor.decorations", "git.decorations", "files.readonly"].some((k) => e.affectsConfiguration(k))) {
				schedule();
			}
		}),
		{ dispose: () => { clearTimeout(timer); clearTimeout(changesTimer); watcher?.dispose(); } },
	);
	update();
	connectGit(context);
}

function deactivate() {}

module.exports = { activate, deactivate };
