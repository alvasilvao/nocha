#!/usr/bin/env bash
# The page's Update button, end to end: two made-up releases from this checkout's last commit, in a registry on this
# computer; the first installed, then updated by the updater (bin/nocha-updater); then a broken one, which must
# leave Nocha as it was. Needs Docker. GitHub runs it on every push (.github/workflows/check.yml); it isn't part
# of bin/nocha check. Everything it makes is named nocha-rehearsal, and goes at the end.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
N=nocha-rehearsal PORT=8806
T="$(mktemp -d "${TMPDIR:-/tmp}/$N.XXXXXX")"
export NOCHA_PUBLISHED=localhost:5056/nocha
unset NOCHA_ENV_FILE
D="$T/data/state/update" O="$T/data/origin.git" # in the data folder, where the updater can reach it
clean() {
  local code=$?
  if ((code)); then cat "$T/setup.log" "$D/run" "$D/update.log" 2>/dev/null || true; docker logs "$N-updater" 2>&1 | tail -20 || true; fi
  docker rm -f -v "$N" "$N-updater" "$N-updating" "$N-tailscale" "$N-trial" "$N-registry" >/dev/null 2>&1 || true
  docker volume rm "$N-claude" "$N-pi" >/dev/null 2>&1 || true
  docker network rm "${N}_default" >/dev/null 2>&1 || true
  { docker images -q "$N"; docker images -q "$NOCHA_PUBLISHED"; } | sort -u | xargs -r docker rmi -f >/dev/null 2>&1 || true
  rm -rf "$T"
}
trap clean EXIT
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
  git -C "$T/work" push -q origin "$1" "$1^{commit}:refs/heads/release"
}
commit() { git -C "$T/work" -c user.name=rehearsal -c user.email=rehearsal@example.com commit -q --allow-empty -am "$1"; }
version() { docker exec "$N" cat /app/web/.output/version.json | sed 's/.*"version":"\([^"]*\)".*/\1/'; }
update() { # the state it must end in
  local s=""
  rm -f "$D/run"
  date +%s >"$D/update"
  for _ in $(seq 240); do
    s="$(sed -n 's/^state=//p' "$D/run" 2>/dev/null || true)"
    [[ "$s" == done || "$s" == failed ]] && break
    sleep 1
  done
  [[ "$s" == "$1" ]] || { echo "the update ended as '$s', not $1"; exit 1; }
}
is() { [[ "$(version)" == "$1" ]] || { echo "Nocha is $(version), not $1"; exit 1; }; }

docker run -d --name "$N-registry" -p 127.0.0.1:5056:5000 registry:2 >/dev/null
mkdir -p "$T/data" "$T/notes"
git clone -q --bare "$SRC" "$O"
git -C "$O" tag | xargs -r git -C "$O" tag -d >/dev/null
git clone -q "$O" "$T/work"
git -C "$T/work" checkout -q --detach "$(git -C "$SRC" rev-parse HEAD)"
say "v0.0.1, installed"
publish v0.0.1
git clone -q -b release "$O" "$T/code"
printf 'NOCHA_CONTAINER=%s\nNOCHA_PORT=%s\nNOCHA_CLAUDE_VOLUME=%s-claude\n' "$N" "$PORT" "$N" >"$T/code/.env"
"$T/code/bin/nocha" setup --notes "$T/notes" --data "$T/data" </dev/null >"$T/setup.log" 2>&1
is v0.0.1
for _ in $(seq 20); do [[ -f "$D/alive" ]] && break; sleep 1; done
[[ -f "$D/alive" ]] || { echo "the updater isn't there"; exit 1; }
if docker exec "$N" sh -c 'command -v docker || test -e /var/run/docker.sock'; then echo "Nocha can reach Docker"; exit 1; fi
say "v0.0.2, from the updater"
commit "Second release"
publish v0.0.2
update done
is v0.0.2
say "v0.0.3 is broken: Nocha stays as it was"
sed -i '2i exit 1' "$T/work/docker/start"
commit "Broken release"
publish v0.0.3
update failed
is v0.0.2
curl -fsS -m 10 "http://127.0.0.1:$PORT/api/health" >/dev/null
say "All good"
