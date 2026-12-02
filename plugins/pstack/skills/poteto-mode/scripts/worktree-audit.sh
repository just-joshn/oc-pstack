#!/usr/bin/env bash
# Read-only worktree prune audit. Classifies every git worktree by size, merge
# state, uncommitted work, remote/PR state, the most recent OpenCode session that
# ran in it, and whether an active session or live worker uses it. Emits a table
# sorted by size with a suggested bucket. Never fetches, writes refs or deletes
# anything; deletion stays a human-gated step in the playbook.
#
# Usage: worktree-audit.sh [-b|--base <ref>] [--sessions-json <file>] [repo-path]
#   --sessions-json takes the scoped JSON from pstack_history (worktrees). Its
#   active sessions and live workers mark their checkouts in use.
#   repo-path defaults to the current repo.
#   -b sets the actual base ref used by the MERGED column (e.g. upstream/integration).
#   Without it, use the current branch's configured remote, or the sole remote,
#   and that remote's default branch. Pass -b if the PR target differs or the base is unknown.
#   The base is read as it is locally; fetch it yourself first if it may be stale.
set -u

base=""
sessions_json=""
while [ $# -gt 0 ]; do
	case "$1" in
	--sessions-json)
		[ $# -ge 2 ] && [ -r "$2" ] || { echo "error: $1 needs a readable file" >&2; exit 2; }
		case "$2" in /*) sessions_json="$2" ;; *) sessions_json="$PWD/$2" ;; esac
		shift 2 ;;
	-b|--base) [ $# -ge 2 ] || { echo "error: $1 needs a ref" >&2; exit 2; }; base="$2"; shift 2 ;;
	-h|--help) sed -n '2,/^set -u/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
	-*) echo "error: unknown option: $1" >&2; exit 2 ;;
	*) break ;;
	esac
done

repo="${1:-$(git rev-parse --show-toplevel 2>/dev/null)}"
[ -z "$repo" ] && { echo "not in a git repo; pass a repo path" >&2; exit 1; }
cd "$repo" || exit 1
git rev-parse --git-dir >/dev/null 2>&1 || { echo "error: not a git repo: $repo" >&2; exit 1; }

# Main worktree is the first entry; everything else is a candidate.
main_wt=$(git worktree list --porcelain | awk '/^worktree /{print substr($0, 10); exit}')

remotes=$(git remote)
if [ -z "$base" ]; then
	branch=$(git branch --show-current)
	configured_remote=$(git config --get "branch.$branch.remote" 2>/dev/null || :)
	if [[ -z "$configured_remote" || "$configured_remote" == "." ]]; then
		[[ "$remotes" == *$'\n'* ]] || configured_remote=$remotes
	fi
	if [[ -n "$configured_remote" && "$configured_remote" != "." ]]; then
		base=$(git symbolic-ref --short "refs/remotes/$configured_remote/HEAD" 2>/dev/null || :)
	fi
	[ -n "$base" ] || {
		echo "error: no configured default base; pass -b <actual-base-ref>" >&2
		exit 1
	}
	echo "warn: no -b given; MERGED checks against $base" >&2
fi

# Resolve the base without fetching: the audit stays read-only. A remote-tracking
# base names the remote used for the REMOTE column.
resolved_base=$(git rev-parse --symbolic-full-name --verify --quiet --end-of-options "$base" 2>/dev/null || :)
base_remote=""
if [[ -z "$resolved_base" || "$resolved_base" == refs/remotes/* ]]; then
	tracking_ref=${resolved_base:-$base}
	tracking_ref=${tracking_ref#refs/remotes/}
	while IFS= read -r name; do
		# Remote names can contain slashes; the longest match identifies the remote.
		if [[ "$tracking_ref" == "$name/"* && ${#name} -gt ${#base_remote} ]]; then
			base_remote=$name
		fi
	done <<<"$remotes"
	[ -n "$base_remote" ] && base="refs/remotes/$tracking_ref"
fi
git rev-parse --verify --quiet --end-of-options "$base^{commit}" >/dev/null 2>&1 || {
	echo "error: base ref not found: $base (the audit does not fetch; fetch it first)" >&2
	exit 1
}

# GNU coreutils (Linux, Homebrew gnubin) reads `stat -f` as file system status
# and `date -r` as a file, so pick the stat and date flags once.
if stat -c %Y / >/dev/null 2>&1; then
	stat_fmt=(-c '%Y %n'); fmt_day() { date -d "@$1" '+%Y-%m-%d'; }
else
	stat_fmt=(-f '%m %N'); fmt_day() { date -r "$1" '+%Y-%m-%d'; }
fi

# PR state by branch, fetched once as [{number, state, head}] with a lowercase
# state. Origin when its CLI can read this repo's PRs, otherwise gh. Empty when
# neither can.
prs=$(mktemp)
if command -v origin >/dev/null 2>&1 \
	&& raw=$(origin pr list --author "@me" --state all --limit 1000 \
		--json number,status,headRef 2>/dev/null); then
	printf '%s' "$raw" | jq '[.[] | {number, state: .status, head: .headRef}]' > "$prs" 2>/dev/null
elif raw=$(gh pr list --author "@me" --state all --limit 1000 \
	--json number,state,headRefName 2>/dev/null); then
	printf '%s' "$raw" | jq '[.[] | {number, state: (.state | ascii_downcase), head: .headRefName}]' > "$prs" 2>/dev/null
fi
[ -s "$prs" ] || echo "[]" > "$prs"

# Paths compare canonically: OpenCode may report /private/var where Git says /var.
canonical() { (cd "$1" 2>/dev/null && pwd -P) || printf '%s\n' "$1"; }

# From the scoped inventory: each directory's newest session (epoch seconds), and
# the directories an active session or a live (not removed or lost) worker uses.
recent_dirs=$(mktemp); busy_dirs=$(mktemp)
if [ -n "$sessions_json" ]; then
	jq -r '.lastSessionUpdated // {} | to_entries[] | "\(.value / 1000 | floor)\t\(.key)"' "$sessions_json" |
		while IFS=$'\t' read -r ts dir; do printf '%s\t%s\n' "$ts" "$(canonical "$dir")"; done > "$recent_dirs"
	jq -r '((.sessions // [])[] | select(.active == true) | .directory),
		((.workers // [])[] | select(.directory != null and .state != "removed" and .state != "lost") | .directory)' \
		"$sessions_json" | while IFS= read -r dir; do canonical "$dir"; done > "$busy_dirs"
fi
session_ts() { awk -F'\t' -v wt="$1" '$2 == wt && $1 > max {max = $1} END {print max + 0}' "$recent_dirs"; }
in_use() { grep -Fxq -- "$1" "$busy_dirs"; }
now=$(date +%s)

echo "# base: $base"
printf "SIZE\tAGE\tMERGED\tDIRTY\tREMOTE\tPR\tLAST_CHAT\tBUCKET\tWORKTREE\n"

git worktree list --porcelain | awk '/^worktree /{print substr($0, 10)}' | while read -r wt; do
	[ "$wt" = "$main_wt" ] && continue
	wt_path=$(canonical "$wt")

	size=$(du -sh "$wt" 2>/dev/null | awk '{print $1}')
	head=$(git -C "$wt" rev-parse HEAD 2>/dev/null)
	head_ts=$(git -C "$wt" log -1 --format='%ct' HEAD 2>/dev/null || echo 0)
	age=$([ "$head_ts" -gt 0 ] 2>/dev/null && echo "$(( (now - head_ts) / 86400 ))d" || echo "?")

	# Squash-merged branches are not ancestors of the base, so PR state is the
	# real signal; merge-base only catches fast-forward/rebase merges.
	git merge-base --is-ancestor "$head" "$base" 2>/dev/null && merged=YES || merged=no

	# Distinguish real WIP (tracked edits) from disposable untracked scratch.
	porcelain=$(git -C "$wt" status --porcelain 2>/dev/null)
	if [ -z "$porcelain" ]; then dirty=clean
	elif printf '%s\n' "$porcelain" | grep -qv '^??'; then
		dirty="wip:$(printf '%s\n' "$porcelain" | grep -cv '^??')"
	else dirty="scratch:$(printf '%s\n' "$porcelain" | grep -c '^??')"; fi

	branch=$(git -C "$wt" symbolic-ref --quiet --short HEAD 2>/dev/null || echo "")
	remote=no-remote
	if [ -z "$branch" ]; then
		remote=detached
	else
		published=$(git -C "$wt" rev-parse --symbolic-full-name --verify --quiet '@{push}' 2>/dev/null || :)
		if [[ "$published" != refs/remotes/* ]]; then
			published=$(git -C "$wt" rev-parse --symbolic-full-name --verify --quiet '@{upstream}' 2>/dev/null || :)
		fi
		if [[ "$published" != refs/remotes/* && -n "$base_remote" ]]; then
			published="refs/remotes/$base_remote/$branch"
		fi
		if [[ "$published" == refs/remotes/* ]] && git -C "$wt" show-ref --verify --quiet "$published"; then
			[ "$(git -C "$wt" rev-parse "$published")" = "$head" ] &&
				remote=pushed ||
				remote="ahead$(git -C "$wt" rev-list --count "$published..HEAD")"
		fi
	fi

	pr=$([ -n "$branch" ] && jq -r --arg b "$branch" \
		'.[] | select(.head==$b) | "#\(.number)/\(.state)"' "$prs" 2>/dev/null | head -1)
	[ -z "$pr" ] && pr="-"

	# Most recent OpenCode session located in this worktree.
	last="-"; last_ts=$(session_ts "$wt_path")
	if [ "${last_ts:-0}" -gt 0 ] 2>/dev/null; then last=$(fmt_day "$last_ts" 2>/dev/null)
	else last_ts=0; fi
	recent=$([ "$last_ts" -gt 0 ] 2>/dev/null && [ $(( (now - last_ts) / 86400 )) -le 4 ] && echo yes || echo no)

	# Safe means clean, merged and unused. Untracked scratch is uncommitted data, a
	# closed-unmerged PR is not merged, and an active session or live worker is use.
	if [[ "$dirty" == wip:* ]]; then bucket=hold-wip
	elif [[ "$dirty" == scratch:* ]]; then bucket=hold-scratch
	elif in_use "$wt_path"; then bucket=hold-in-use
	else
		case "$pr" in */open|*/draft) bucket=hold-open-pr ;; *)
			if [ "$recent" = yes ]; then bucket=verify-recent-chat
			elif [ "$merged" = YES ] || [[ "$pr" == */merged ]]; then bucket=safe
			else bucket=review; fi ;;
		esac
	fi

	printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n" \
		"$size" "$age" "$merged" "$dirty" "$remote" "$pr" "$last" "$bucket" "$wt"
done | sort -t$'\t' -k1,1 -rh

rm -f "$prs" "$recent_dirs" "$busy_dirs"
