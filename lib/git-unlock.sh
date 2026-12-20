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
