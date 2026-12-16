// Session detection: X11 is supported in v0.1. Wayland is detected clearly and
// reported as not supported yet (basic support is planned after X11 is solid).

export function detectSession(env = process.env, readdirSync = null, runtimeDir = null) {
  const sessionType = String(env.XDG_SESSION_TYPE || "").toLowerCase();
  const waylandDisplay = env.WAYLAND_DISPLAY;
  const display = env.DISPLAY;

  let type = "unknown";
  if (sessionType === "wayland" || waylandDisplay) {
    type = "wayland";
  } else if (sessionType === "x11" || display) {
    type = "x11";
  } else if (runtimeDir && readdirSync) {
    // Last resort: look for wayland sockets in XDG_RUNTIME_DIR
    try {
      const entries = readdirSync(runtimeDir);
      if (entries.some((e) => e.startsWith("wayland-"))) type = "wayland";
    } catch {
      /* ignore */
    }
  }

  if (type === "wayland") {
    return {
      type,
      supported: false,
      message:
        "Wayland detected. Ozerfly v0.1 does not support Wayland yet (basic support is planned). Please log in with an X11 session for now.",
    };
  }
  if (type === "x11") {
    return {
      type,
      supported: true,
      message: "X11 detected.",
    };
  }
  return {
    type,
    supported: false,
    message:
      "Could not detect the display server. On Linux, Ozerfly currently needs an X11 session. On Windows and macOS no display server detection is needed.",
  };
}
