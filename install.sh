#!/usr/bin/env bash
# Install Nocha:  curl -fsSL https://raw.githubusercontent.com/alvasilvao/nocha/release/install.sh | bash
# Options go to `nocha setup`:  … | bash -s -- --notes ~/notes
# It gets the launcher (bin/nocha) into ~/.local/share/nocha (NOCHA_APP=…) and runs its setup, which checks this
# computer, asks which notes to use and downloads the newest release. No copy of the code is made.
set -euo pipefail

main() {
  local app="${NOCHA_APP:-$HOME/.local/share/nocha}"
  local from="${NOCHA_LAUNCHER_URL:-https://raw.githubusercontent.com/alvasilvao/nocha/release/bin/nocha}"
  command -v curl >/dev/null || { echo "Nocha's install needs curl (e.g. sudo apt install curl)" >&2; exit 1; }
  # Installed already: its own launcher, which is its version's.
  if [[ ! -x "$app/bin/nocha" ]]; then
    [[ ! -e "$app/.git" ]] || { echo "$app is a copy of Nocha's code: set NOCHA_APP to another folder" >&2; exit 1; }
    mkdir -p "$app/bin"
    curl -fsSL "$from" -o "$app/bin/nocha.new"
    chmod +x "$app/bin/nocha.new"
    # Empty until setup downloads a release: it marks the folder as an install.
    : >"$app/RELEASE"
    mv "$app/bin/nocha.new" "$app/bin/nocha"
  fi
  if [[ ! -e "$HOME/.local/bin/nocha" || -L "$HOME/.local/bin/nocha" ]]; then
    mkdir -p "$HOME/.local/bin" && ln -sfn "$app/bin/nocha" "$HOME/.local/bin/nocha" || true
  fi
  # Piped into bash, its input is this script: setup's questions are asked at the terminal, if there is one.
  if [[ ! -t 0 ]] && { true </dev/tty; } 2>/dev/null; then
    exec "$app/bin/nocha" setup "$@" </dev/tty
  fi
  exec "$app/bin/nocha" setup "$@"
}

# All of it is read before any of it runs: half a download does nothing.
main "$@"
