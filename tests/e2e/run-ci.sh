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
export XDG_CURRENT_DESKTOP=GNOME
export XDG_SESSION_TYPE=x11

# Private dbus session + gnome-keyring with an unlocked default keyring
# (password supplied via stdin — an empty password would leave no default
# keyring, pop up a dialog, and hang the test). Everything fails loudly with
# diagnostics: a silently broken keychain is exactly the kind of bug this test
# exists to catch.
dbus-run-session -- bash -c '
  set -euo pipefail
  CTL="$HOME/.keyring-control"
  mkdir -p "$CTL"
  chmod 700 "$CTL"

  printf "ci-test" | gnome-keyring-daemon --unlock --components=secrets -C "$CTL" >"$HOME/keyring-env.sh" 2>"$HOME/keyring-daemon.log"
  sleep 1

  # The Secrets Service must be registered on the session bus, otherwise
  # Electron safeStorage reports "encryption not available".
  if ! dbus-send --session --print-reply --dest=org.freedesktop.DBus \
       /org/freedesktop/DBus org.freedesktop.DBus.ListNames 2>/dev/null \
       | grep -q "org.freedesktop.secrets"; then
    echo "FATAL: org.freedesktop.secrets is not on the session bus"
    cat "$HOME/keyring-daemon.log"
    exit 1
  fi

  echo "keyring ready"
  # --password-store=gnome-libsecret: headless runners have no recognised
  # desktop environment, so Electron would otherwise pick the insecure
  # "basic_text" backend and report encryption unavailable.
  exec npx electron tests/e2e/e2e.js --password-store=gnome-libsecret
'