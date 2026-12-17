#!/usr/bin/env bash
# Run the packaged-app end-to-end test in a headless X session with a REAL
# keychain (dbus + gnome-keyring) and a window manager.
#
# Usage: tests/e2e/run-ci.sh /path/to/Ozerfly-<version>.AppImage
#
# Env:
#   OZERFLY_E2E_EXTRACT=1  pass --appimage-extract-and-run (needed when FUSE
#                          is unavailable, e.g. most CI runners)
set -euo pipefail

APPIMAGE="${1:?usage: run-ci.sh <path-to-AppImage>}"
export OZERFLY_E2E_APPIMAGE="$APPIMAGE"
export OZERFLY_E2E_EXTRACT="${OZERFLY_E2E_EXTRACT:-1}"

# Isolated HOME so the test keyring never touches the real user keyring.
export HOME="$(mktemp -d)"
export XDG_CONFIG_HOME="$HOME/.config"
mkdir -p "$XDG_CONFIG_HOME"

# A lightweight window manager so windows are placed and focused realistically.
# Skipped when a WM is already running (local desktop sessions).
if command -v openbox >/dev/null 2>&1 && [ -z "${OZERFLY_E2E_NO_WM:-}" ]; then
  openbox >/dev/null 2>&1 &
  OPENBOX_PID=$!
  trap 'kill "$OPENBOX_PID" 2>/dev/null || true' EXIT
  sleep 1
fi

export ELECTRON_DISABLE_SANDBOX=1

# Private dbus session + gnome-keyring with an unlocked empty-password
# keyring, so libsecret never pops an interactive prompt.
dbus-run-session -- bash -c '
  set -euo pipefail
  mkdir -p "$HOME/.keyring-control"
  chmod 700 "$HOME/.keyring-control"
  eval "$(gnome-keyring-daemon --start --components=secrets -C "$HOME/.keyring-control")"
  # Create/unlock the default keyring with an empty password.
  printf "" | gnome-keyring-daemon --unlock -C "$HOME/.keyring-control" || true
  exec npx electron tests/e2e/e2e.js
'