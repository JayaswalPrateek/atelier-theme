const vscode = require("vscode");

let item;

function create() {
	const config = vscode.workspace.getConfiguration("atelierPanelToggle");
	const alignment = config.get("alignment") === "right"
		? vscode.StatusBarAlignment.Right
		: vscode.StatusBarAlignment.Left;
	const icon = config.get("icon") || "chevron-up";

	item?.dispose();
	// Alignment and priority are fixed at creation, so settings changes rebuild the item.
	item = vscode.window.createStatusBarItem("panelToggle", alignment, config.get("priority"));
	item.name = "Panel Toggle";
	item.text = `$(${icon})`;
	item.tooltip = "Toggle Panel";
	item.command = "workbench.action.togglePanel";
	item.show();
}

function activate(context) {
	create();
	context.subscriptions.push(
		vscode.workspace.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration("atelierPanelToggle")) create();
		}),
		{ dispose: () => item?.dispose() },
	);
}

function deactivate() {}

module.exports = { activate, deactivate };
