#!/bin/sh
# Merge upstream Smooth UI changes into this repo, but only when the merge is
# clean. Anything unexpected (local edits, a merge in progress, conflicts)
# stops the script with a non-zero exit and leaves the repo untouched.
set -eu

REPO="$(cd "$(dirname "$0")" && pwd)"
BRANCH=main
REMOTE=upstream
UPSTREAM="$REMOTE/main"

cd "$REPO"

fail() { echo "vscode-ui: $*" >&2; exit 1; }

[ "$(git rev-parse --abbrev-ref HEAD)" = "$BRANCH" ] \
    || fail "not on '$BRANCH' (on '$(git rev-parse --abbrev-ref HEAD)'), skipping."

GIT_DIR="$(git rev-parse --git-dir)"
for state in MERGE_HEAD REBASE_HEAD CHERRY_PICK_HEAD rebase-merge rebase-apply; do
    [ ! -e "$GIT_DIR/$state" ] || fail "a merge/rebase is in progress, skipping."
done

[ -z "$(git status --porcelain --untracked-files=no)" ] \
    || fail "uncommitted changes in $REPO, commit or stash them first."

git fetch --quiet "$REMOTE"

if git merge-base --is-ancestor "$UPSTREAM" HEAD; then
    echo "vscode-ui: up to date with $UPSTREAM."
    exit 0
fi

NEW="$(git rev-list --count "HEAD..$UPSTREAM")"
echo "vscode-ui: $NEW new upstream commit(s):"
git --no-pager log --oneline "HEAD..$UPSTREAM"

# Dry-run the merge in memory; the working tree and index are not touched.
status=0
CONFLICTS="$(git merge-tree --write-tree --name-only HEAD "$UPSTREAM")" || status=$?
if [ "$status" -gt 1 ]; then
    fail "git merge-tree failed (exit $status), not merged."
elif [ "$status" -eq 1 ]; then
    echo "vscode-ui: merging $UPSTREAM would conflict in:" >&2
    echo "$CONFLICTS" | sed -n '2,/^$/p' | sed '/^$/d; s/^/  /' >&2
    fail "not merged. Resolve by hand: cd $REPO && git merge $UPSTREAM"
fi

BEFORE="$(git rev-parse HEAD)"
git merge --quiet --no-edit -m "Merge $UPSTREAM" "$UPSTREAM"

if git diff --quiet "$BEFORE" HEAD -- css.css js.js; then
    echo "vscode-ui: merged; css.css and js.js unchanged, nothing to reload."
else
    echo "vscode-ui: merged changes to:"
    git --no-pager diff --stat "$BEFORE" HEAD -- css.css js.js
    echo "vscode-ui: review the new rules against Atelier, then in VS Code run"
    echo "  'Reload Custom CSS and JS' and restart. Undo with: git -C $REPO reset --hard $BEFORE"
fi
