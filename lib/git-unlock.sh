# Sourced by bin/notes-commit and bin/nocha-backup: a git lock left behind by a git that was killed (an
# out-of-memory kill, a hard stop) is removed, else every commit after fails until someone does.
# Only one older than 10 minutes, and only while no git runs here: a live git's lock stays.
#   unlock_git <repo folder>
unlock_git() {
  local lock
  [[ -d "$1/.git" && ! -L "$1/.git" ]] || return 0
  # index.lock, HEAD.lock, a branch's (refs/heads/main.lock).
  while IFS= read -r -d '' lock; do
    if pgrep -x git >/dev/null 2>&1; then return 0; fi
    echo "removing a stale git lock: $lock" >&2
    rm -f "$lock"
  done < <(find "$1/.git" -path "$1/.git/objects" -prune -o -type f -name '*.lock' -mmin +10 -print0 2>/dev/null)
}

# Everything in a repo's folder added, but what's in a git repository inside it: git would run commands in
# there, by that repository's own config (a filter, core.fsmonitor), and a job's run can make one.
# One that can't be read is left out, the rest added: then it returns 1.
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
  git -C "$1" add -A --ignore-errors -- "${only[@]}" || return 1
}
