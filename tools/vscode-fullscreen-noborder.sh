#!/bin/sh
# Remove the 1px macOS window outline around VS Code in (non-native) fullscreen.
#
# macOS draws that outline as part of the window shadow, and CSS can't reach
# it: it's outside the web page VS Code renders. This patches VS Code's main
# process so that entering simple fullscreen (window.nativeFullScreen: false)
# turns the window shadow off, and leaving it turns the shadow back on.
#
# VS Code updates replace the patched file. The LaunchAgent
# local.vscode-repatch (vscode-repatch.js) re-applies this patch on its own,
# so --undo only sticks after `launchctl bootout gui/$(id -u)/local.vscode-repatch`.
# It is safe to run twice. mainImpl.js isn't in product.json's checksums, so
# VS Code won't report the install as corrupt.
#
#   vscode-fullscreen-noborder.sh          apply (or confirm already applied)
#   vscode-fullscreen-noborder.sh --undo   remove the patch
#   vscode-fullscreen-noborder.sh --check  report whether it's applied
#
# Quit VS Code fully (Cmd+Q) and reopen it for a change to take effect.
set -eu

APP="${VSCODE_APP:-/Applications/Visual Studio Code.app}"
FILE="$APP/Contents/Resources/app/out/mainImpl.js"
MARK='/*atelier-noshadow*/'

[ -f "$FILE" ] || { echo "noborder: $FILE not found" >&2; exit 1; }

applied() { grep -qF "$MARK" "$FILE"; }

case "${1:-}" in
--check)
    if applied; then echo "noborder: applied"; else echo "noborder: not applied"; exit 1; fi
    ;;
--undo)
    applied || { echo "noborder: not applied, nothing to undo"; exit 0; }
    perl -0pi -e 's{\Q'"$MARK"'\E[^;]*;}{}g' "$FILE"
    applied && { echo "noborder: undo failed" >&2; exit 1; }
    echo "noborder: removed. Restart VS Code."
    ;;
"")
    applied && { echo "noborder: already applied"; exit 0; }
    # Minified names change between releases, so match the shape:
    #   setSimpleFullScreen(e){let t=this.win;
    # and insert  /*mark*/t?.setHasShadow(!e);  right after it.
    perl -0pi -e 's{(setSimpleFullScreen\((\w+)\)\{let (\w+)=this\.win;)}{$1'"$MARK"'$3?.setHasShadow(!$2);}' "$FILE"
    applied || { echo "noborder: setSimpleFullScreen not found in this VS Code version, nothing changed" >&2; exit 1; }
    echo "noborder: applied. Quit VS Code (Cmd+Q) and reopen it."
    ;;
*)
    echo "usage: $0 [--check|--undo]" >&2; exit 2
    ;;
esac
