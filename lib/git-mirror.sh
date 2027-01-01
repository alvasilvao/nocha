# Sourced by bin/notes-commit and bin/nocha-backup: a copy of a repo's history outside its folder, so whatever
# deletes the folder, its .git with it, doesn't delete the history too.

# Where the copies are: the recovery volume, a folder per space (known in a docker exec too, which doesn't
# inherit docker/start's exports). Nothing without one.
recovery_dir() {
  if [[ "${NOCHA_SPACE_ID:-}" =~ ^[0-9a-f]{32}$ ]]; then echo "/recovery/$NOCHA_SPACE_ID"; else echo "${NOCHA_RECOVERY:-}"; fi
}

# The repo's HEAD in the bare repo COPY, as main. It only ever gains: a history that doesn't go on from what it holds
# (the repo's .git was deleted and made anew, or rewritten) keeps the old one under before-<when>.
#   mirror_git <repo folder> <copy> <what it is, for the message>
mirror_git() (
  repo="$(cd "$1" && pwd -P)" copy="$2"
  umask 077
  git() { command git -c core.hooksPath=/dev/null -c core.fsmonitor=false "$@"; }
  git -C "$repo" rev-parse -q --verify HEAD >/dev/null || exit 0
  if [[ ! -d "$copy" ]]; then
    mkdir -p "$(dirname "$copy")"
    echo '*' >"$(dirname "$copy")/.gitignore" # not part of the data folder's own history
    git init -q --bare -b main "$copy"
  fi
  git --git-dir="$copy" fetch -q "$repo" HEAD || exit 1
  old="$(git --git-dir="$copy" rev-parse -q --verify refs/heads/main || true)"
  if [[ -n "$old" ]] && ! git --git-dir="$copy" merge-base --is-ancestor "$old" FETCH_HEAD; then
    kept="before-$(date '+%Y%m%d-%H%M%S')-${old:0:8}"
    git --git-dir="$copy" branch -q "$kept" "$old" || exit 1
    echo "$3 history was replaced: the earlier one is kept in $copy as $kept" >&2
  fi
  git --git-dir="$copy" update-ref refs/heads/main FETCH_HEAD
)
