#!/bin/sh
# One CV variant per job posting: a branch, a worktree to edit it in, a PDF.
#
#   variant.sh new  <slug>   branch cv/<slug> off main, worktree, npm ci
#   variant.sh pdf  <slug>   build that worktree's PDF, copy it to pdf/
#   variant.sh base          build main's PDF once, for the page count to beat
#   variant.sh list          every variant branch and its PDF
#   variant.sh rm   <slug>   remove the worktree (the branch stays)
#
# Worktrees live beside the repository, in ../cv-variants/<slug>, so the main
# checkout — and whatever is uncommitted in it — is never switched or touched.
# The posting text goes in ../cv-variants/postings/, outside every git tree:
# it is somebody else's text and the repository is public.
set -eu

REPO=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
# From inside a worktree, show-toplevel names the worktree; the common dir
# names the real repository either way.
REPO=$(cd "$(git -C "$REPO" rev-parse --git-common-dir)/.." && pwd)
ROOT=$(dirname "$REPO")/cv-variants
mkdir -p "$ROOT/pdf" "$ROOT/postings"

slug() {
	[ -n "${1:-}" ] || { echo "usage: $0 $cmd <slug>" >&2; exit 2; }
	printf '%s' "$1" | grep -Eq '^[a-z0-9][a-z0-9-]*$' ||
		{ echo "slug must be lowercase letters, digits and dashes: $1" >&2; exit 2; }
}

# The phone number reaches the PDF only from CV_PHONE or .env.local; a
# worktree has no .env.local of its own, so it borrows the main checkout's.
link_env() {
	if [ -f "$REPO/.env.local" ] && [ ! -e "$1/.env.local" ]; then
		ln -s "$REPO/.env.local" "$1/.env.local"
	fi
	[ -f "$REPO/.env.local" ] || [ -n "${CV_PHONE:-}" ] ||
		echo "note: no CV_PHONE and no $REPO/.env.local — the PDF will have no phone number" >&2
}

render() { # <dir> → prints the PDF path
	(cd "$1" && npx vite build >/dev/null && node scripts/pdf.mjs) >&2
	ls -t "$1"/dist/*.pdf | head -1
}

cmd=${1:-}
case "$cmd" in
new)
	slug "${2:-}"
	dir=$ROOT/$2
	[ ! -e "$dir" ] || { echo "$dir already exists" >&2; exit 1; }
	if git -C "$REPO" show-ref --quiet "refs/heads/cv/$2"; then
		git -C "$REPO" worktree add "$dir" "cv/$2"
	else
		git -C "$REPO" worktree add -b "cv/$2" "$dir" main
	fi
	(cd "$dir" && npm ci --no-audit --no-fund >/dev/null)
	link_env "$dir"
	echo "$dir"
	;;
pdf)
	slug "${2:-}"
	dir=$ROOT/$2
	[ -d "$dir" ] || { echo "no worktree at $dir — run: $0 new $2" >&2; exit 1; }
	link_env "$dir"
	pdf=$(render "$dir")
	mkdir -p "$ROOT/pdf/$2"
	cp "$pdf" "$ROOT/pdf/$2/"
	echo "$ROOT/pdf/$2/$(basename "$pdf")"
	;;
base)
	dir=$ROOT/.main
	if [ -d "$dir" ]; then
		git -C "$dir" checkout --quiet --detach main
	else
		git -C "$REPO" worktree add --detach "$dir" main >/dev/null
		(cd "$dir" && npm ci --no-audit --no-fund >/dev/null)
	fi
	link_env "$dir"
	render "$dir"
	;;
list)
	git -C "$REPO" for-each-ref --format='%(refname:short)  %(committerdate:short)  %(subject)' 'refs/heads/cv/'
	find "$ROOT/pdf" -name '*.pdf' 2>/dev/null | sort
	;;
rm)
	slug "${2:-}"
	git -C "$REPO" worktree remove "$ROOT/$2"
	echo "worktree removed; branch cv/$2 kept"
	;;
*)
	sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
	exit 2
	;;
esac
