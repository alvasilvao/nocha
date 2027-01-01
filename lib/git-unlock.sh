# Sourced by bin/notes-commit and bin/nocha-backup: a git lock left behind by a git that was killed (an
# out-of-memory kill, a hard stop) is removed, else every commit after fails until someone does.
# Only one older than 10 minutes, and only while no git runs here: a live git's lock stays.
#   unlock_git <repo folder>
unlock_git() {
  local lock="$1/.git/index.lock"
  [[ -f "$lock" ]] || return 0
  [[ -n "$(find "$lock" -mmin +10 2>/dev/null)" ]] || return 0
  if pgrep -x git >/dev/null 2>&1; then return 0; fi
  echo "removing a stale git lock: $lock" >&2
  rm -f "$lock"
}

# Everything in a repo's folder added, but what's in a git repository inside it: git would run commands in
# there, by that repository's own config (a filter, core.fsmonitor), and a job's run can make one.
#   add_all <repo folder>
add_all() {
  local d only=(.)
  if [[ "${2:-}" == notes ]]; then
    # A literal ignored directory as a pathspec makes git add fail. A glob
    # excludes the directory entry and its contents even if ignores are removed.
    only+=(":(exclude,icase).[n]ocha" ":(exclude,icase).[n]ocha/*" ":(exclude,icase).[n]ocha-stage-*")
  fi
  while IFS= read -r -d '' d; do
    d="${d#./}"
    d="${d%/*}"
    echo "not kept in the history: $1/$d, a git repository of its own" >&2
    # As a glob that means just this path (the first character escaped too): a literal one that's ignored (in state/)
    # makes git add fail.
    d="\\${d:0:1}$(sed 's/[][*?\\]/\\&/g' <<<"${d:1}")"
    only+=(":(exclude)$d" ":(exclude)$d/*")
  done < <(cd "$1" && find . \( -path ./.git -o -ipath ./.nocha -o -ipath "./.nocha-stage-*" \) -prune -o -iname .git -print0 -prune 2>/dev/null)
  git -C "$1" add -A -- "${only[@]}"
}
