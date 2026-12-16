import { describe, it, expect } from "vitest";
import { detectSession } from "../src/agent/session.js";

describe("session detection", () => {
  it("detects X11 via XDG_SESSION_TYPE", () => {
    const s = detectSession({ XDG_SESSION_TYPE: "x11" });
    expect(s.type).toBe("x11");
    expect(s.supported).toBe(true);
  });

  it("detects X11 via DISPLAY fallback", () => {
    const s = detectSession({ DISPLAY: ":0" });
    expect(s.type).toBe("x11");
    expect(s.supported).toBe(true);
  });

  it("detects Wayland via XDG_SESSION_TYPE and refuses it", () => {
    const s = detectSession({ XDG_SESSION_TYPE: "wayland" });
    expect(s.type).toBe("wayland");
    expect(s.supported).toBe(false);
    expect(s.message).toMatch(/not support Wayland yet/i);
  });

  it("detects Wayland via WAYLAND_DISPLAY even when XDG says x11", () => {
    const s = detectSession({ XDG_SESSION_TYPE: "x11", WAYLAND_DISPLAY: "wayland-0" });
    expect(s.type).toBe("wayland");
    expect(s.supported).toBe(false);
  });

  it("falls back to wayland sockets in XDG_RUNTIME_DIR", () => {
    const fakeReaddir = () => ["wayland-0", "pulse"];
    const s = detectSession({}, fakeReaddir, "/run/user/1000");
    expect(s.type).toBe("wayland");
  });

  it("reports unknown when nothing is set", () => {
    const s = detectSession({});
    expect(s.type).toBe("unknown");
    expect(s.supported).toBe(false);
  });
});
