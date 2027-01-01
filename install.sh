#!/usr/bin/env bash
# Install Nocha:  curl -fsSL https://raw.githubusercontent.com/alvasilvao/nocha/release/install.sh | bash
# Options go to `nocha setup`:  … | bash -s -- --space ~/Nocha
# It gets the launcher (bin/nocha) into ~/.local/share/nocha (NOCHA_APP=…) and runs its setup, which checks this
# computer, asks for your space (the folder with your notes and Nocha's data) and downloads the newest release. No copy of the code is made.
# Installed already: it asks whether to update or start fresh, which deletes nothing. With no terminal, it updates.
set -euo pipefail

fail() { printf 'nocha: %s\n' "$*" >&2; exit 1; }
short() { if [[ "$1" == "$HOME"/* ]]; then printf '~%s' "${1#"$HOME"}"; else printf '%s' "$1"; fi; }
get() { [[ -f "$APP/.env" ]] && sed -n "s/^$1=//p" "$APP/.env" | tail -1 | sed 's/^"\(.*\)"$/\1/' || true; }
running() { [[ "$(docker inspect -f '{{.State.Running}}' "$1" 2>/dev/null || true)" == true ]]; }

disk() { df -P "$1" | awk 'NR == 2 { sub(/^.*% +/, ""); print }'; } # where the disk a folder is on is mounted

launcher() { # the newest release's, as bin/nocha.new
  mkdir -p "$APP/bin"
  curl -fsSL "${NOCHA_LAUNCHER_URL:-https://raw.githubusercontent.com/alvasilvao/nocha/release/bin/nocha}" -o "$APP/bin/nocha.new" ||
    fail "couldn't download Nocha: nothing changed"
  chmod +x "$APP/bin/nocha.new"
}
use_launcher() {
  # Empty until setup downloads a release: it marks the folder as an install.
  : >"$APP/RELEASE"
  mv -f "$APP/bin/nocha.new" "$APP/bin/nocha"
}
link_command() {
  if [[ ! -e "$HOME/.local/bin/nocha" || -L "$HOME/.local/bin/nocha" ]]; then
    mkdir -p "$HOME/.local/bin" && ln -sfn "$APP/bin/nocha" "$HOME/.local/bin/nocha" || true
  fi
}

# A Nocha set up from another folder has this name already: said before anything is made here.
not_another() {
  local from dir=""
  from="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' "$NAME" 2>/dev/null || true)"
  from="${from%%,*}" # the first: after a rollback there are two (bin/nocha, compose)
  [[ -n "$from" && "$(dirname "$from")" != "$APP" ]] || return 0
  # The folder it was started from may be gone since (bin/nocha deploy's copy).
  [[ ! -d "$(dirname "$from")" ]] || dir=" ($(short "$(dirname "$from")"))"
  fail "there's a Nocha on this computer already, set up from another folder$dir. Nothing changed.
  To use or update that one, run bin/nocha there. To replace it: docker rm -f $NAME, then this again (its notes and data stay).
  For a second one beside it: put NOCHA_CONTAINER=nocha2, NOCHA_PORT=8797 and NOCHA_PI_VOLUME=nocha2-pi in
  $(short "$APP")/.env, then this again, with  bash -s -- --space ~/Nocha2"
}

# The newest release's number (v1.2.3), from where GitHub sends its "latest" page; nothing when it can't be asked.
newest() {
  local url
  url="$(curl -fsSLI -m 10 -o /dev/null -w '%{url_effective}' "${NOCHA_LATEST_URL:-https://github.com/alvasilvao/nocha/releases/latest}" 2>/dev/null || true)"
  [[ ! "${url##*/}" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || printf '%s' "${url##*/}"
}

# The release that runs here. Its image says: the install folder's files are the newest release's from the moment an
# update downloads it, also when the update then fails or is rolled back.
have() {
  local rel="" image
  image="$(get NOCHA_IMAGE)"
  ! docker image inspect "$image" >/dev/null 2>&1 ||
    rel="$(docker run --rm --network none --entrypoint cat "$image" /app/RELEASE 2>/dev/null || true)"
  [[ "$rel" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || rel="$(cat "$APP/RELEASE" 2>/dev/null || true)"
  printf '%s' "$rel"
}

installed() { # Nocha is here: update it, start fresh, or leave it
  local have new current="" a
  have="$(have)"
  new="$(newest)"
  [[ -z "$have" || -z "$new" || "$(printf '%s\n' "$have" "$new" | sort -V | tail -1)" != "$have" ]] || current=1
  if [[ ! -t 0 ]]; then
    if [[ -n $current ]]; then keep "$have"; fi
    update
  fi
  if [[ -n $current ]]; then
    printf 'Nocha %s is already installed, and it is the newest.\n  1) Keep it, and start it if it is stopped\n' "$have"
  else
    printf 'Nocha%s is already installed%s.\n  1) Update it: your notes, jobs and settings stay\n' "${have:+ $have}" "${new:+ ($new is out)}"
  fi
  printf '  2) Start fresh: a new, empty Nocha. Nothing is deleted\n  3) Cancel\n'
  while true; do
    read -r -p "1, 2 or 3 [1]: " a || a=3
    case "$a" in
    "" | 1) if [[ -n $current ]]; then keep "$have"; else update; fi ;;
    2) fresh ;;
    3) echo "Nothing changed."; exit 0 ;;
    esac
  done
}
update() { link_command; exec "$APP/bin/nocha" update; }
keep() { # release
  local port
  link_command
  port="$(get NOCHA_PORT)"
  running "$NAME" || exec "$APP/bin/nocha" start
  echo "Nocha $1 is the newest, and it's running: http://127.0.0.1:${port:-8787}"
  exit 0
}

# A new, empty Nocha in place of this one, whose data folder, settings and sign-ins are put aside, never deleted.
# If the new one can't be set up, or it's stopped before it is, this one is put back.
fresh() {
  local notes a lock pid
  notes="$(get NOCHA_SPACE)"
  [[ "$notes" == /* && "$(get NOCHA_SPACE_ID)" =~ ^[0-9a-f]{32}$ ]] || fail "No space configured. Nothing changed."
  data="$notes/.nocha"
  [[ -d "$data" && ! -L "$notes" && ! -L "$data" && ! -L "$data/state" && ! -L "$data/state/space-id" &&
    "$(cat "$data/state/space-id")" == "$(get NOCHA_SPACE_ID)" ]] || fail "Space missing or replaced. Nothing changed."
  when="$(date +%Y-%m-%d)"
  [[ ! -e "$notes-data-before-$when" && ! -e "$APP/.env.before-$when" ]] || when="$when-$(date +%H%M%S)"
  aside="$notes-data-before-$when"
  [[ ! -e "$aside" && ! -L "$aside" && ! -e "$APP/.env.before-$when" && "$(disk "$data")" == "$(disk "$(dirname "$aside")")" ]] ||
    fail "Cannot put the original data aside safely, nothing changed"
  cat <<END

Starting fresh:
  • Your notes in $(short "$notes") are not touched. You choose again which folder to use.
  • Nocha's data (jobs, posts, settings) is kept, moved to $(short "$aside")
  • The new Nocha has none of it: you sign in to your AI and add your phone and other devices again.
END
  read -r -p "Start fresh? [y/N] " a || a=""
  [[ "$a" =~ ^[Yy] ]] || { echo "Nothing changed."; exit 0; }
  docker info >/dev/null 2>&1 || fail "Docker isn't running, or you can't use it: nothing changed"
  # Only ever renamed: a folder that's a disk of its own can't be, and mv would copy it, then delete it.
  if [[ -d "$data" && ! -L "$data" && "$(disk "$data")" != "$(disk "$(dirname "$data")")" ]]; then
    fail "$data is on a disk of its own, so it can't be renamed: nothing changed. Setup with another space starts fresh too, once Nocha is removed (docs/install.md, Remove)"
  fi
  # An update going on (bin/nocha's lock: its pid, or the updater's container).
  lock="$APP/.env.lock.d" pid="$(cat "$APP/.env.lock.d/pid" 2>/dev/null || true)"
  if [[ -d "$lock" ]] && { [[ "$pid" == updater:* ]] && running "$NAME-updating" || kill -0 "$pid" 2>/dev/null; }; then
    fail "an update is running: nothing changed"
  fi
  launcher
  files="$APP/.files-before-$when"
  stopped="" switched=""
  trap cut_off INT TERM HUP
  keep_files || put_back "Couldn't keep a copy of the settings"
  echo "Stopping Nocha (a job that's running gets a minute to end)"
  stopped=1
  WAIT_RUNS=60 "$APP/bin/nocha" stop || put_back "Nocha didn't stop"
  if [[ -e "$data" ]]; then
    mv "$data" "$aside" || put_back "Couldn't move $data"
  fi
  mv -f "$APP/.env.new" "$APP/.env" || put_back "Couldn't change the settings"
  switched=1
  # The containers only: they're attached to the folder that moved.
  docker rm -f "$NAME" "$NAME-tailscale" "$NAME-updater" >/dev/null 2>&1 || true
  use_launcher || put_back "Couldn't put the new launcher in place"
  link_command
  # Setup says when it's live by naming its image: from then on the new one stays, whatever comes after.
  "$APP/bin/nocha" setup || a=failed
  live || put_back "The new Nocha wasn't set up"
  trap - INT TERM HUP
  rm -rf "$files"
  kept
  [[ "$a" != failed ]] || exit 1
  exit 0
}
live() { [[ -n $switched && -n "$(get NOCHA_IMAGE)" ]]; }
kept() {
  printf '\nThe Nocha from before is kept: its data in %s, its settings in %s\n(to go back: docs/install.md, Start fresh)\n' \
    "$(short "$aside")" "$(short "$APP/.env.before-$when")"
}
cut_off() { # Ctrl-C, a closed terminal
  live || put_back "Stopped"
  rm -rf "$files"
  kept || true
  exit 130
}
FILES=(bin compose.yml docker RELEASE) # the install folder's own
# Everything that can fail for want of room, before anything is stopped: a copy of the install's files, the settings
# as they are, and the new Nocha's.
keep_files() {
  local f
  mkdir -p "$files" || return 1
  for f in "${FILES[@]}"; do
    [[ ! -e "$APP/$f" ]] || cp -Rp "$APP/$f" "$files/" || return 1
  done
  cp -p "$APP/.env" "$APP/.env.before-$when" || return 1
  # What was set by hand (its name, its port) stays; the sign-ins are new, in volumes of their own.
  { grep -vE '^(NOCHA_IMAGE|NOCHA_PREVIOUS|NOCHA_SPACE|NOCHA_SPACE_ID|NOCHA_LEGACY_SPACE|NOCHA_NAME|NOCHA_CLAUDE_VOLUME|NOCHA_PI_VOLUME)=' "$APP/.env.before-$when" || true
    printf 'NOCHA_PI_VOLUME=%s-pi-%s\n' "$NAME" "$when"; } >"$APP/.env.new" || return 1
  chmod 600 "$APP/.env.new"
}
# The Nocha from before again, from wherever starting fresh got to. What the new one made is moved aside too.
put_back() { # why
  trap '' INT TERM HUP
  set +e # its terminal may be gone: saying so mustn't stop it
  local f left=""
  printf '\n%s: putting back the Nocha from before\n' "$1" >&2
  if [[ -e "$aside" ]]; then
    docker rm -f "$NAME" "$NAME-tailscale" "$NAME-updater" >/dev/null 2>&1
    if [[ -e "$data" ]]; then left="${data%/.nocha}-data-unfinished-$when-$(date +%H%M%S)"; mv "$data" "$left"; fi
    if [[ -e "$data" ]] || ! mv "$aside" "$data"; then
      fail "couldn't move it back. Nothing is lost: its data is in $aside, its settings in $APP/.env.before-$when (to go back: docs/install.md, Start fresh)"
    fi
  fi
  if [[ -f "$APP/.env.before-$when" ]]; then mv -f "$APP/.env.before-$when" "$APP/.env"; fi
  for f in "${FILES[@]}"; do
    [[ ! -e "$files/$f" ]] || { rm -rf "${APP:?}/$f" && mv "$files/$f" "$APP/$f"; }
  done
  rm -rf "$files" "$APP/.env.new" "$APP/bin/nocha.new"
  [[ -z $stopped ]] || "$APP/bin/nocha" start || fail "Nocha is as it was, but it didn't start: nocha start"
  [[ -z "$left" ]] || printf 'What the new one had made is in %s\n' "$(short "$left")" >&2
  fail "Nocha is as it was"
}

main() {
  APP="${NOCHA_APP:-$HOME/.local/share/nocha}"
  command -v curl >/dev/null || fail "Nocha's install needs curl (e.g. sudo apt install curl)"
  NAME="$(get NOCHA_CONTAINER)"; NAME="${NAME:-nocha}"
  # Piped into bash, its input is this script (all read by now): questions are asked at the terminal, if there is one.
  if [[ ! -t 0 ]]; then
    if { true </dev/tty; } 2>/dev/null; then exec </dev/tty; else exec </dev/null; fi
  fi
  if [[ ! -x "$APP/bin/nocha" ]]; then
    [[ ! -e "$APP/.git" ]] || fail "$APP is a copy of Nocha's code: set NOCHA_APP to another folder"
    not_another
    launcher
    use_launcher
  elif [[ $# == 0 && -n "$(get NOCHA_IMAGE)" ]]; then
    installed
  fi
  # New here, a setup that didn't finish, or options for the one that's here.
  link_command
  exec "$APP/bin/nocha" setup "$@"
}

# All of it is read before any of it runs: half a download does nothing.
main "$@"
