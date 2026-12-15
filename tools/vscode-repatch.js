// Re-apply my VS Code patches after an update, with no manual steps.
//
// Run by the LaunchAgent local.vscode-repatch through VS Code's own binary in
// Node mode (ELECTRON_RUN_AS_NODE=1), so it works whatever Node is installed
// and macOS lets it write inside the app bundle: the writer is VS Code itself.
//
// What it does, each step skipped when already in place:
//   1. Custom CSS and JS: inlines the files listed in vscode_custom_css.imports
//      into workbench.html, the same way the "Custom CSS and JS Loader"
//      extension's Reload command does (same markers and backup file, so the
//      extension's own commands keep working).
//   2. Fixes workbench.html's checksum in product.json, so VS Code doesn't
//      report the install as corrupt.
//   3. Fullscreen border: same patch as vscode-fullscreen-noborder.sh.
//   4. If 1 or 3 had to be redone (an update replaced the files) and VS Code
//      was started under 3 minutes ago, i.e. by the update itself, it quits
//      and reopens VS Code so the patches load. Otherwise it posts a
//      notification instead of interrupting.
//   5. If VS Code's code changed so much that a patch no longer fits, VS Code is
//      left as it is and a notification says so, once per VS Code version.
//
//   vscode-repatch.js [--dry-run] [--no-restart]
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { execFileSync, spawnSync } = require("child_process");

const APP = process.env.VSCODE_APP || "/Applications/Visual Studio Code.app";
const APPDIR = path.join(APP, "Contents/Resources/app");
const SETTINGS = path.join(os.homedir(), "Library/Application Support/Code/User/settings.json");
const HTML_KEY = "vs/code/electron-browser/workbench/workbench.html";
const HTML = path.join(APPDIR, "out", HTML_KEY);
const MAIN = path.join(APPDIR, "out/mainImpl.js");
const PRODUCT = path.join(APPDIR, "product.json");
const NOSHADOW_MARK = "/*atelier-noshadow*/";
const RESTART_WINDOW_S = 180;
const ALERTED = process.env.VSCODE_REPATCH_ALERTED || path.join(os.homedir(), ".local/state/vscode-repatch/alerted");

const DRY = process.argv.includes("--dry-run");
const NO_RESTART = process.argv.includes("--no-restart");

const log = (...a) => console.log(new Date().toISOString(), "vscode-repatch:", ...a);
const write = (f, s) => { if (!DRY) fs.writeFileSync(f, s); };

// settings.json is JSONC: drop comments and trailing commas, leave strings alone
function parseJsonc(text) {
    let out = "", i = 0;
    while (i < text.length) {
        const c = text[i], n = text[i + 1];
        if (c === '"') {
            let j = i + 1;
            while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
            out += text.slice(i, j + 1); i = j + 1;
        } else if (c === "/" && n === "/") {
            while (i < text.length && text[i] !== "\n") i++;
        } else if (c === "/" && n === "*") {
            const end = text.indexOf("*/", i + 2);
            i = end < 0 ? text.length : end + 2;
        } else { out += c; i++; }
    }
    return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("base64").replace(/=+$/, "");

// ---- 1. Custom CSS and JS -------------------------------------------------

function clearExistingPatches(html) {   // copied from be5invis.vscode-custom-css
    html = html.replace(/<!-- !! VSCODE-CUSTOM-CSS-START !! -->[\s\S]*?<!-- !! VSCODE-CUSTOM-CSS-END !! -->\n*/, "");
    html = html.replace(/<!-- !! VSCODE-CUSTOM-CSS-SESSION-ID [\w-]+ !! -->\n*/g, "");
    html = html.replace(/<script>\/\* eslint-env browser \*\/[\s\S]*?__CUSTOM_CSS_JS_INDICATOR_CLS[\s\S]*?<\/script>\n*/g, "");
    return html;
}

function resolveVars(url) {
    const vars = { userHome: os.homedir(), cwd: process.cwd(), workspaceFolder: "", pathSeparator: "/", "/": "/" };
    return url.replace(/\$\{([^{}]+)\}/g, (s, k) =>
        k in vars ? vars[k] : k.startsWith("env:") ? (process.env[k.split(":")[1]] ?? k.split(":")[2] ?? "") : s);
}

async function injection(imports) {
    let res = "";
    for (const item of imports) {
        if (typeof item !== "string" || !item) continue;
        const url = /^file:/.test(item) ? resolveVars(item) : item;
        const ext = path.extname(new URL(url).pathname);
        if (ext !== ".css" && ext !== ".js") throw new Error(`unsupported import ${item}`);
        const body = /^file:/.test(url)
            ? fs.readFileSync(require("url").fileURLToPath(url))
            : Buffer.from(await (await fetch(url)).arrayBuffer());
        res += ext === ".css" ? `<style>${body}</style>` : `<script>${body}</script>`;
    }
    return res;
}

function indicatorJs() {
    const base = path.join(os.homedir(), ".vscode/extensions");
    const dir = fs.readdirSync(base).filter((d) => d.startsWith("be5invis.vscode-custom-css-")).sort().pop();
    return dir ? `<script>${fs.readFileSync(path.join(base, dir, "src/statusbar.js"), "utf8")}</script>` : "";
}

async function patchCustomCss() {
    const cfg = parseJsonc(fs.readFileSync(SETTINGS, "utf8"));
    const imports = cfg["vscode_custom_css.imports"];
    if (!Array.isArray(imports)) return "not configured";

    const html = fs.readFileSync(HTML, "utf8");
    const existing = html.match(/<!-- !! VSCODE-CUSTOM-CSS-SESSION-ID ([0-9a-fA-F-]+) !! -->/);
    const fresh = !existing;   // no markers: an update put back the stock file
    const id = existing ? existing[1] : crypto.randomUUID();

    let want = clearExistingPatches(html).replace(/<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>/, "");
    want = want.replace(/(<\/head>)/, `<!-- !! VSCODE-CUSTOM-CSS-SESSION-ID ${id} !! -->\n` +
        "<!-- !! VSCODE-CUSTOM-CSS-START !! -->\n" + await injection(imports) + "<!-- !! VSCODE-CUSTOM-CSS-END !! -->\n</head>");
    if (cfg["vscode_custom_css.statusbar"] !== false) {
        const ind = indicatorJs();
        if (ind) want = want.replace(/(<\/body>)/, ind + "\n</body>");
    }
    if (!want.includes("VSCODE-CUSTOM-CSS-START")) return "pattern not found";   // no </head> to put it before
    if (want === html) return "ok";

    if (fresh) {   // back up the stock file the way the extension does
        const dir = path.dirname(HTML);
        for (const f of fs.readdirSync(dir)) if (f.endsWith(".bak-custom-css") && !DRY) fs.unlinkSync(path.join(dir, f));
        write(path.join(dir, `workbench.${id}.bak-custom-css`), clearExistingPatches(html));
    }
    write(HTML, want);
    return fresh ? "applied after update" : "refreshed";
}

// ---- 2. checksum -----------------------------------------------------------

function fixChecksum() {
    const text = fs.readFileSync(PRODUCT, "utf8");
    const old = JSON.parse(text).checksums?.[HTML_KEY];
    if (!old) return "no checksum entry";
    const now = sha(fs.readFileSync(HTML));
    if (old === now) return "ok";
    write(PRODUCT, text.replace(`"${old}"`, `"${now}"`));   // keep the file's formatting
    return "updated";
}

// ---- 3. fullscreen border --------------------------------------------------

function patchNoBorder() {
    const js = fs.readFileSync(MAIN, "utf8");
    if (js.includes(NOSHADOW_MARK)) return "ok";
    const re = /(setSimpleFullScreen\((\w+)\)\{let (\w+)=this\.win;)/;
    if (!re.test(js)) return "pattern not found";
    write(MAIN, js.replace(re, (m, all, arg, win) => `${all}${NOSHADOW_MARK}${win}?.setHasShadow(!${arg});`));
    return "applied after update";
}

// ---- 4. restart ------------------------------------------------------------

function runningMainPid() {
    const r = spawnSync("/usr/bin/pgrep", ["-x", "Code"], { encoding: "utf8" });
    const exe = path.join(APP, "Contents/MacOS/Code");
    for (const pid of r.stdout.split("\n").filter(Boolean)) {
        const cmd = spawnSync("/bin/ps", ["-o", "command=", "-p", pid], { encoding: "utf8" }).stdout.trim();
        if (cmd.startsWith(exe) && !cmd.includes("--type=") && pid !== String(process.pid)) return pid;
    }
    return null;
}

function notify(text, title = "VS Code patched") {
    spawnSync("/usr/bin/osascript", ["-e", `display notification ${JSON.stringify(text)} with title ${JSON.stringify(title)}`]);
}

// The job runs every 30 min, so say it once per VS Code version, not every time.
function alertOnce(what) {
    if (DRY) return;
    const version = JSON.parse(fs.readFileSync(path.join(APPDIR, "package.json"), "utf8")).version;
    const key = `${version} ${what}`;
    const old = fs.existsSync(ALERTED) ? fs.readFileSync(ALERTED, "utf8") : "";
    if (old.split("\n").includes(key)) return;
    fs.mkdirSync(path.dirname(ALERTED), { recursive: true });
    fs.writeFileSync(ALERTED, `${old}${key}\n`);
    notify(`VS Code ${version}: ${what}. VS Code itself is fine. Log: ~/Library/Logs/vscode-repatch.log`, "VS Code patch needs a look");
}

function restartIfJustUpdated() {
    const pid = runningMainPid();
    if (!pid) return "not running";
    const age = parseInt(spawnSync("/bin/ps", ["-o", "etime=", "-p", pid], { encoding: "utf8" }).stdout
        .trim().split(/[-:]/).reduce((acc, v, i, a) =>
            acc + Number(v) * [1, 60, 3600, 86400][a.length - 1 - i], 0), 10);
    if (NO_RESTART || age > RESTART_WINDOW_S) {
        notify("Quit and reopen VS Code to load the re-applied patches.");
        return `running ${age}s, notified`;
    }
    if (DRY) return `would restart (running ${age}s)`;
    spawnSync("/usr/bin/osascript", ["-e", 'quit app "Visual Studio Code"']);
    for (let i = 0; i < 60 && runningMainPid(); i++) execFileSync("/bin/sleep", ["0.5"]);
    if (runningMainPid()) { notify("Couldn't restart VS Code (it didn't quit). Quit and reopen it."); return "quit timed out"; }
    execFileSync("/usr/bin/open", ["-a", APP]);
    return `restarted (was running ${age}s)`;
}

// ---- main ------------------------------------------------------------------

(async () => {
    if (![HTML, MAIN, PRODUCT].every((f) => fs.existsSync(f))) {
        log("VS Code files not all present (mid-update?), will retry on the next trigger");
        return;
    }
    const css = await patchCustomCss();
    const checksum = fixChecksum();
    const border = patchNoBorder();
    if (css === "pattern not found") alertOnce("the custom CSS/JS couldn't be added");
    if (border === "pattern not found") alertOnce("the fullscreen border patch no longer fits");
    const updated = [css, border].some((s) => s.includes("after update"));
    const restart = updated ? restartIfJustUpdated() : "not needed";
    const changed = [css, checksum, border].some((s) => s !== "ok") || updated;
    if (changed || DRY) log(JSON.stringify({ dry: DRY, css, checksum, border, restart }));
})().catch((e) => {
    log("error:", e.stack || e);
    process.exitCode = 1;
    try { alertOnce("re-applying the patches failed"); } catch { /* mid-update: next run */ }
});
