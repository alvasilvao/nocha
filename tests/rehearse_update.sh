#!/usr/bin/env bash
# Installing and updating, end to end: made-up releases from this checkout's last commit, in a registry on this
# computer. install.sh installs the first, the updater (the page's Update button) puts in the second, a broken one
# must leave Nocha as it was, an install from a clone (how it was done before) moves to the installed layout, and
# the install line again, at a terminal, starts fresh with the one before put aside.
# Needs Docker. GitHub runs it on every push (.github/workflows/check.yml); it isn't part of bin/nocha check.
# Everything it makes is named nocha-rehearsal, and goes at the end.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
N=nocha-rehearsal PORT=8806
T="$(mktemp -d "${TMPDIR:-/tmp}/$N.XXXXXX")"
export NOCHA_PUBLISHED=localhost:5056/nocha
unset NOCHA_ENV_FILE
D="$T/first/.nocha/state/update" O="$T/data/origin.git" # in the data folder, where the updater can reach it
clean() {
  local code=$?
  if ((code)); then cat "$T/setup.log" "$D/run" "$D/update.log" 2>/dev/null || true; docker logs "$N-updater" 2>&1 | tail -20 || true; fi
  docker rm -f -v "$N" "$N-updater" "$N-updating" "$N-tailscale" "$N-trial" "$N-registry" >/dev/null 2>&1 || true
  docker volume ls -q | grep "^$N[-_]" | xargs -r docker volume rm >/dev/null 2>&1 || true
  docker network rm "${N}_default" >/dev/null 2>&1 || true
  { docker images -q "$N"; docker images -q "$NOCHA_PUBLISHED"; } | sort -u | xargs -r docker rmi -f >/dev/null 2>&1 || true
  rm -rf "$T"
}
trap clean EXIT
# A Docker config of its own: yours may name a sign-in helper that isn't there, and then every push fails. It needs no
# sign-ins, only the Docker you use and the commands you added to it.
export DOCKER_HOST="${DOCKER_HOST:-$(docker context inspect -f '{{.Endpoints.docker.Host}}')}"
mkdir -p "$T/docker"
if [[ -d "${DOCKER_CONFIG:-$HOME/.docker}/cli-plugins" ]]; then ln -s "$(cd "${DOCKER_CONFIG:-$HOME/.docker}/cli-plugins" && pwd)" "$T/docker/cli-plugins"; fi
export DOCKER_CONFIG="$T/docker"
say() { printf '== %s\n' "$*"; }
publish() { # tag: the work folder's commit, as a release
  local t
  git -C "$T/work" tag "$1"
  "$T/work/bin/nocha" image "$NOCHA_PUBLISHED:$1" >"$T/setup.log" 2>&1
  "$T/work/bin/nocha" image "$NOCHA_PUBLISHED:$1-updater" updater >"$T/setup.log" 2>&1
  for t in "$1" "$1-updater"; do
    docker push -q "$NOCHA_PUBLISHED:$t" >/dev/null
    docker rmi "$NOCHA_PUBLISHED:$t" >/dev/null
  done
  docker pull -q "$NOCHA_PUBLISHED:$1" >/dev/null
  docker tag "$NOCHA_PUBLISHED:$1" "$NOCHA_PUBLISHED:latest"
  docker push -q "$NOCHA_PUBLISHED:latest" >/dev/null
  docker rmi "$NOCHA_PUBLISHED:$1" "$NOCHA_PUBLISHED:latest" >/dev/null
  git -C "$T/work" push -q origin "$1" "$1^{commit}:refs/heads/release"
}
commit() { git -C "$T/work" -c user.name=rehearsal -c user.email=rehearsal@example.com commit -q --allow-empty -am "$1"; }
version() { docker exec "$N" cat /app/web/.output/version.json | sed 's/.*"version":"\([^"]*\)".*/\1/'; }
update() { # the state it must end in
  local s=""
  rm -f "$D/run"
  docker exec "$N" sh -c 'date +%s >"$NOCHA_REQUESTS/update"'
  for _ in $(seq 240); do
    s="$(sed -n 's/^state=//p' "$D/run" 2>/dev/null || true)"
    [[ "$s" == done || "$s" == failed ]] && break
    sleep 1
  done
  [[ "$s" == "$1" ]] || { echo "the update ended as '$s', not $1"; exit 1; }
}
is() { [[ "$(version)" == "$1" ]] || { echo "Nocha is $(version), not $1"; exit 1; }; }

docker run -d --name "$N-registry" -p 127.0.0.1:5056:5000 registry:2 >/dev/null
settings() { # folder: this rehearsal's own names, never the real Nocha's
  printf 'NOCHA_CONTAINER=%s\nNOCHA_PORT=%s\nNOCHA_CLAUDE_VOLUME=%s-claude\n' "$N" "$PORT" "$N" >"$1/.env"
}
mkdir -p "$T/data" "$T/notes" "$T/home" "$T/app"
git clone -q --bare "$SRC" "$O"
git -C "$O" tag | xargs -r git -C "$O" tag -d >/dev/null
git clone -q "$O" "$T/work"
git -C "$T/work" checkout -q --detach "$(git -C "$SRC" rev-parse HEAD)"
say "v0.0.1, installed by install.sh"
publish v0.0.1
settings "$T/app"
HOME="$T/home" NOCHA_APP="$T/app" NOCHA_LAUNCHER_URL="file://$SRC/bin/nocha" \
  bash -s -- --space "$T/first" <"$SRC/install.sh" >"$T/setup.log" 2>&1
is v0.0.1
[[ ! -e "$T/app/.git" && ! -e "$T/app/web" && ! -e "$T/app/lib" ]] || { echo "the install has code in it"; exit 1; }
[[ "$T/home/.local/bin/nocha" -ef "$T/app/bin/nocha" ]] || { echo "there's no nocha command"; exit 1; }
for _ in $(seq 20); do [[ -f "$D/alive" ]] && break; sleep 1; done
[[ -f "$D/alive" ]] || { echo "the updater isn't there"; exit 1; }
if docker exec "$N" sh -c 'command -v docker || test -e /var/run/docker.sock'; then echo "Nocha can reach Docker"; exit 1; fi
say "The manager has no home mount and only the disposable reader sees the vault list"
mkdir -p "$T/home/Example/.obsidian"
if docker inspect --format '{{range .Mounts}}{{println .Source}}{{end}}' "$N-updater" | grep -Fx "$T/home"; then exit 1; fi
docker exec "$N" sh -c 'echo "{\"id\":\"test\",\"path\":\"\"}" >"$NOCHA_REQUESTS/browse"'
for _ in $(seq 25); do [[ -s "$D/folders.json" ]] && break; sleep 1; done
grep -q '"name": "Example"' "$D/folders.json"
say "Switch to the test vault, then update with that vault mounted"
docker exec "$N" sh -c 'printf "%s" "$1" >"$NOCHA_REQUESTS/notes"' sh "{\"path\":\"$T/home/Example\"}"
for _ in $(seq 140); do
  if grep -Eq '^state=(done|failed)$' "$D/notes.run" 2>/dev/null; then break; fi
  sleep 1
done
grep -qx 'state=done' "$D/notes.run" || { cat "$D/notes.log"; exit 1; }
docker exec "$N" test -d /notes/.obsidian
D="$T/home/Example/.nocha/state/update"
docker exec "$N" sh -c 'test -s /data/state/space-id && test ! -e /notes/.nocha/state'
say "v0.0.2, from the updater"
commit "Second release"
publish v0.0.2
update done
is v0.0.2
[[ "$(cat "$T/app/RELEASE")" == v0.0.2 ]] || { echo "the launcher didn't move on"; exit 1; }
say "v0.0.3 is broken: Nocha stays as it was"
sed -i '2i exit 1' "$T/work/docker/start"
commit "Broken release"
publish v0.0.3
update failed
is v0.0.2
curl -fsS -m 10 "http://127.0.0.1:$PORT/api/health" >/dev/null
say "v0.0.4: an install from a clone moves over"
sed -i '2{/^exit 1$/d}' "$T/work/docker/start"
commit "Fixed release"
publish v0.0.4
docker rm -f -v "$N" "$N-updater" "$N-tailscale" >/dev/null
git -C "$T/work" push -qf origin "v0.0.2^{commit}:refs/heads/release"
git clone -q -b release "$O" "$T/code"
settings "$T/code"
# As it was then: built by the clone's own setup, with the clone's settings.
HOME="$T/home" "$T/code/bin/nocha" setup --space "$T/notes" </dev/null >"$T/setup.log" 2>&1
is v0.0.2
HOME="$T/home" NOCHA_APP="$T/moved" "$T/code/bin/nocha" update </dev/null >"$T/setup.log" 2>&1
is v0.0.4
[[ -f "$T/moved/.env" && ! -e "$T/code/.env" && ! -e "$T/moved/.git" ]] || { echo "it didn't move"; exit 1; }
say "Start fresh, from the install line again"
echo mine >"$T/notes/mine.md"
echo old >"$T/notes/.nocha/old"
# At a terminal: 2, yes, then a new folder for the notes.
env -u DISPLAY -u WAYLAND_DISPLAY HOME="$T/home" NOCHA_APP="$T/moved" NOCHA_LAUNCHER_URL="file://$SRC/bin/nocha" \
  python3 -c '
import os, pty, sys
pid, fd = pty.fork()
if pid == 0:
    os.execvp("bash", ["bash", "-c", "cat \"$1\" | bash", "-", sys.argv[1]])
os.write(fd, b"2\ny\n1\n")
while True:
    try:
        got = os.read(fd, 4096)
    except OSError:
        break
    if not got:
        break
    os.write(1, got)
sys.exit(os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]))' "$SRC/install.sh" >"$T/setup.log" 2>&1
is v0.0.4
curl -fsS -m 10 "http://127.0.0.1:$PORT/api/health" >/dev/null
[[ "$(cat "$T"/notes-data-before-*/old)" == old && ! -e "$T/notes/.nocha" && -f "$T/home/Nocha/.nocha/nocha.toml" && "$(cat "$T/notes/mine.md")" == mine ]] ||
  { echo "the one before wasn't put aside whole"; exit 1; }
docker volume inspect "$N-claude" >/dev/null || { echo "the sign-in before is gone"; exit 1; }
say "Back to the one before, as docs/install.md says"
"$T/moved/bin/nocha" stop >"$T/setup.log" 2>&1
mv "$T"/notes-data-before-* "$T/notes/.nocha"
cp "$T"/moved/.env.before-* "$T/moved/.env"
docker rm -f "$N" "$N-tailscale" "$N-updater" >/dev/null
HOME="$T/home" "$T/moved/bin/nocha" update </dev/null >"$T/setup.log" 2>&1
is v0.0.4
[[ "$(docker exec "$N" cat /data/old)" == old && "$(docker exec "$N" cat /notes/mine.md)" == mine ]] || { echo "it isn't the one before"; exit 1; }
docker inspect -f '{{range .Mounts}}{{.Name}} {{end}}' "$N" | grep -qw -- "$N-claude" || { echo "its sign-in isn't back"; exit 1; }

docker exec "$N" sh -c 'test -s /data/state/space-id && test ! -e /notes/.nocha/state'
say "All good"
