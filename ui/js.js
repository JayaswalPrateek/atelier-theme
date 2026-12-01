// Dim and blur the window behind the command palette / quick pick.
// The quick input widget is created lazily the first time it opens, so we
// watch the workbench for it instead of polling, then watch its visibility.
(() => {
    const BLUR_ID = "command-blur";
    const FADE_MS = 300;
    let hideTimer = null;

    function isVisible(widget) {
        return widget.isConnected && widget.style.display !== "none";
    }

    function showBlur() {
        clearTimeout(hideTimer);
        let blur = document.getElementById(BLUR_ID);
        if (!blur) {
            const workbench = document.querySelector(".monaco-workbench");
            if (!workbench) return;
            blur = document.createElement("div");
            blur.id = BLUR_ID;
            blur.style.opacity = "0";
            workbench.appendChild(blur);
            void blur.offsetWidth; // commit opacity 0 so the fade-in runs
        }
        blur.style.opacity = "1";
    }

    function hideBlur() {
        const blur = document.getElementById(BLUR_ID);
        if (!blur) return;
        blur.style.opacity = "0";
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => blur.remove(), FADE_MS);
    }

    function watchWidget(widget) {
        const sync = () => (isVisible(widget) ? showBlur() : hideBlur());
        new MutationObserver(sync).observe(widget, { attributes: true, attributeFilter: ["style"] });
        sync();
    }

    function findWidget() {
        const widget = document.querySelector(".quick-input-widget");
        if (widget) {
            watchWidget(widget);
            return true;
        }
        return false;
    }

    function start() {
        if (findWidget()) return;
        const finder = new MutationObserver(() => {
            if (findWidget()) finder.disconnect();
        });
        finder.observe(document.body, { childList: true, subtree: true });
    }

    if (document.body) start();
    else document.addEventListener("DOMContentLoaded", start);
})();

// Breadcrumbs in the status bar.
// With "workbench.editor.showTabs": "none" VS Code still builds a breadcrumbs
// bar for every editor group and reserves a row above the code for it. This
// moves the active group's breadcrumbs (the real widget, so clicks, dropdowns,
// drag and Focus Breadcrumbs keep working) to the right side of the status
// bar, just left of the file name from the Atelier File Label extension, and
// gives the row back to the code.
(() => {
    const SLOT_ID = "atelier-statusbar-breadcrumbs";
    // The slot goes left of the first of these status bar items that exists.
    const ANCHORS = ["jayaswalprateek.atelier-file-label.name", "status.editor.selection"];
    const home = new WeakMap(); // breadcrumbs element -> its parent inside the editor group

    // 1. VS Code reserves BreadcrumbsControl.HEIGHT (22px) above the code
    //    while the breadcrumbs are visible. Catch the class as its static
    //    block assigns HEIGHT, before the workbench is built, and make it 0.
    //    This script runs from <head>, ahead of VS Code's own code.
    let Breadcrumbs = null;
    const isBreadcrumbs = (cls) =>
        typeof cls === "function" &&
        typeof cls.prototype?.isHidden === "function" &&
        typeof cls.prototype?._onSelectEvent === "function" &&
        typeof cls.prototype?.revealLast === "function";
    Object.defineProperty(Function.prototype, "HEIGHT", {
        configurable: true,
        get: () => undefined,
        set(value) {
            const own = { value, writable: true, enumerable: true, configurable: true };
            if (!Breadcrumbs && value === 22 && isBreadcrumbs(this)) {
                Breadcrumbs = this;
                own.value = 0;
                delete Function.prototype.HEIGHT; // found it; stop intercepting
                patch(this);
            }
            Object.defineProperty(this, "HEIGHT", own);
        },
    });

    function patch(cls) {
        const proto = cls.prototype;
        // Re-check placement whenever VS Code updates a breadcrumbs bar.
        for (const name of ["update", "show", "hide"]) {
            const original = proto[name];
            if (typeof original !== "function") continue;
            proto[name] = function (...args) {
                const result = original.apply(this, args);
                scheduleSync();
                return result;
            };
        }
        // See 3. below.
        const select = proto._onSelectEvent;
        proto._onSelectEvent = function (...args) {
            opening = true;
            try {
                return select.apply(this, args);
            } finally {
                opening = false;
            }
        };
    }

    // 2. Keep the active group's breadcrumbs in the status bar slot and the
    //    others back in their groups.
    let queued = false;
    function scheduleSync() {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
            queued = false;
            sync();
        });
    }

    const statusbarObserver = new MutationObserver(scheduleSync);
    const groupObserver = new MutationObserver(scheduleSync);
    const observedGroups = new WeakSet();
    let observedItems = null;

    function placeSlot() {
        const items = document.querySelector(".monaco-workbench .part.statusbar > .right-items");
        if (!items) return null;
        if (items !== observedItems) {
            // VS Code empties this container when it rebuilds the status bar.
            statusbarObserver.disconnect();
            statusbarObserver.observe(items, { childList: true });
            observedItems = items;
        }
        let slot = document.getElementById(SLOT_ID);
        if (!slot) {
            slot = document.createElement("div");
            slot.id = SLOT_ID;
        }
        // The right side is laid out row-reverse: "left of" is "after" in the DOM.
        const anchor = ANCHORS.map((id) => document.getElementById(id)).find((el) => el?.parentElement === items);
        if (anchor) {
            if (anchor.nextElementSibling !== slot) anchor.after(slot);
        } else if (slot.parentElement !== items || slot.nextElementSibling) {
            items.appendChild(slot);
        }
        return slot;
    }

    function sync() {
        if (!Breadcrumbs) return;
        const slot = placeSlot();
        const editorPart = document.querySelector(".monaco-workbench .part.editor");
        if (!slot || !editorPart) return;
        const active = editorPart.querySelector(".editor-group-container.active");
        for (const control of document.querySelectorAll(".breadcrumbs-control")) {
            if (!home.has(control)) {
                if (!editorPart.contains(control)) continue;
                home.set(control, control.parentElement);
            }
            const parent = home.get(control);
            if (!parent.isConnected) {
                control.remove(); // its editor group was closed
                continue;
            }
            const group = parent.closest(".editor-group-container");
            if (group && !observedGroups.has(group)) {
                observedGroups.add(group);
                groupObserver.observe(group, { attributes: true, attributeFilter: ["class"] });
            }
            const target = group === active ? slot : parent;
            if (control.parentElement !== target) target.appendChild(control);
        }
    }

    document.addEventListener("focusin", scheduleSync, true);

    // 3. A breadcrumb dropdown opens below its item and shrinks to the room
    //    left below it, which at the bottom of the window is none. While a
    //    dropdown is being opened, report status bar breadcrumb items as
    //    sitting high enough for a full-size one; CSS then pins the dropdown's
    //    bottom just above the status bar (--atelier-breadcrumbs-picker-bottom).
    let opening = false;
    const getRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
        const rect = getRect.call(this);
        if (!opening) return rect;
        const slot = document.getElementById(SLOT_ID);
        if (!slot || !slot.contains(this)) return rect;
        const win = this.ownerDocument.defaultView;
        const bar = slot.closest(".part.statusbar") || slot;
        document.documentElement.style.setProperty(
            "--atelier-breadcrumbs-picker-bottom",
            `${win.innerHeight - getRect.call(bar).top + 4}px`,
        );
        const pickerHeight = Math.min(win.innerHeight * 0.7, 300); // VS Code's own cap
        return new DOMRect(rect.left, rect.top - pickerHeight - rect.height - 40, rect.width, rect.height);
    };
})();

// Editor selection status item: just "Ln X, Col Y". VS Code appends the
// number of selected characters, "(N selected)", and has no setting to turn it
// off, so the trailing "(...)" is cut from the label whenever VS Code renders
// it. With several cursors the item reads "N selections" (the character count
// in parentheses is cut there too). The cut is by shape, not by the English
// words, so it works in any display language.
(() => {
    const ITEM_ID = "status.editor.selection";
    const strip = (text) => text.replace(/\s*\([^()]*\)\s*$/, "");

    function fix() {
        const item = document.getElementById(ITEM_ID);
        if (!item) return;
        const label = item.querySelector(".statusbar-item-label");
        if (label) {
            const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
            let last = null;
            while (walker.nextNode()) last = walker.currentNode;
            if (last) {
                const text = strip(last.data);
                if (text !== last.data) last.data = text;
            }
        }
        for (const el of [item, label]) {
            const aria = el?.getAttribute("aria-label");
            if (aria && strip(aria) !== aria) el.setAttribute("aria-label", strip(aria));
        }
    }

    function start() {
        const watch = (statusbar) => {
            // Our own edits re-trigger this; fix() then finds nothing to change.
            new MutationObserver(fix).observe(statusbar, { subtree: true, childList: true, characterData: true });
            fix();
        };
        const statusbar = document.querySelector(".monaco-workbench .part.statusbar");
        if (statusbar) return watch(statusbar);
        const finder = new MutationObserver(() => {
            const found = document.querySelector(".monaco-workbench .part.statusbar");
            if (found) {
                finder.disconnect();
                watch(found);
            }
        });
        finder.observe(document.body, { childList: true, subtree: true });
    }

    if (document.body) start();
    else document.addEventListener("DOMContentLoaded", start);
})();

// Breadcrumbs collapse to the lone chevron while the active editor has a
// selection spanning several lines (CSS: #atelier-statusbar-breadcrumbs
// .atelier-collapsed). There's no selection API from here, so this reads the
// editor's selection layer: one .selected-text block per rendered line, so
// blocks on two or more distinct lines mean a multi-line selection. Only the
// rendered lines count, which covers any selection with at least two lines on
// screen.
(() => {
    const SLOT_ID = "atelier-statusbar-breadcrumbs";
    const CLASS = "atelier-collapsed";
    let queued = false;

    function multiLine() {
        const editor = document.querySelector(
            ".monaco-workbench .part.editor .editor-group-container.active .monaco-editor",
        );
        if (!editor) return false;
        const lines = new Set();
        for (const block of editor.querySelectorAll(".view-overlays .selected-text")) {
            lines.add(block.parentElement);
            if (lines.size > 1) return true;
        }
        return false;
    }

    function update() {
        queued = false;
        const slot = document.getElementById(SLOT_ID);
        if (slot) slot.classList.toggle(CLASS, multiLine());
    }

    function schedule() {
        if (queued) return;
        queued = true;
        requestAnimationFrame(update);
    }

    function start() {
        const watch = (part) => {
            new MutationObserver(schedule).observe(part, { subtree: true, childList: true });
            document.addEventListener("focusin", schedule, true);
            schedule();
        };
        const find = () => document.querySelector(".monaco-workbench .part.editor");
        if (find()) return watch(find());
        const finder = new MutationObserver(() => {
            if (find()) {
                finder.disconnect();
                watch(find());
            }
        });
        finder.observe(document.body, { childList: true, subtree: true });
    }

    if (document.body) start();
    else document.addEventListener("DOMContentLoaded", start);
})();
