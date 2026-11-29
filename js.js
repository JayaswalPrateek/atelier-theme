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
