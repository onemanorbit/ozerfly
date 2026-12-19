#!/usr/bin/env bash
# Record the real demo GIF: packaged Ozerfly + real NVIDIA vision model on a
# headless X11 desktop (Xvfb), with a text editor window and ffmpeg capture.
#
# Usage: tests/demo/run-demo.sh /path/to/Ozerfly-<version>.AppImage
set -euo pipefail

APPIMAGE="${1:?usage: run-demo.sh <path-to-AppImage>}"
export OZERFLY_DEMO_APPIMAGE="$APPIMAGE"

# Isolated HOME so the demo keyring never touches the real user keyring.
export HOME="$(mktemp -d)"
export XDG_CONFIG_HOME="$HOME/.config"
mkdir -p "$XDG_CONFIG_HOME"

export ELECTRON_DISABLE_SANDBOX=1
export XDG_CURRENT_DESKTOP=GNOME
export XDG_SESSION_TYPE=x11

# Private dbus session + gnome-keyring with an unlocked default keyring, same
# setup as the packaged-app e2e test.
dbus-run-session -- bash -c '
  set -euo pipefail
  CTL="$HOME/.keyring-control"
  mkdir -p "$CTL"
  chmod 700 "$CTL"

  printf "demo-test" | gnome-keyring-daemon --unlock --components=secrets -C "$CTL" >"$HOME/keyring-env.sh" 2>"$HOME/keyring-daemon.log"
  sleep 1

  if ! dbus-send --session --print-reply --dest=org.freedesktop.DBus \
       /org/freedesktop/DBus org.freedesktop.DBus.ListNames 2>/dev/null \
       | grep -q "org.freedesktop.secrets"; then
    echo "FATAL: org.freedesktop.secrets is not on the session bus"
    cat "$HOME/keyring-daemon.log"
    exit 1
  fi

  openbox >"$HOME/openbox.log" 2>&1 &
  OPENBOX_PID=$!
  trap "kill $OPENBOX_PID 2>/dev/null || true" EXIT
  sleep 1

  exec node tests/demo/demo.mjs
'
