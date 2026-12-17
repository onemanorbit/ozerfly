import { describe, it, expect } from "vitest";
import {
  parsePngSize,
  mapImagePointToScreen,
  parseKeyCombo,
  resolveKeyName,
  pressKeyCombo,
  KEY_ALIASES,
} from "../src/agent/actions.js";

// Same numeric values as @nut-tree-fork/nut-js Key (Escape is 0 on purpose).
const Key = {
  Escape: 0,
  F1: 1,
  Num0: 38,
  Num1: 29,
  Num9: 37,
  Return: 83,
  Tab: 50,
  Delete: 64,
  LeftShift: 87,
  Up: 99,
  Left: 119,
  Down: 120,
  Right: 121,
  Enter: 103,
  LeftControl: 104,
  LeftSuper: 105,
  LeftWin: 106,
  LeftCmd: 107,
  LeftAlt: 108,
  Space: 116,
  A: 72,
  C: 90,
  Home: 43,
  End: 65,
  PageUp: 44,
  PageDown: 66,
  Backspace: 41,
  CapsLock: 71,
  A2: 999,
};

describe("PNG inspection", () => {
  it("reads the dimensions from a real PNG header", () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
      "base64",
    );
    expect(parsePngSize(png)).toEqual({ width: 1, height: 1 });
  });

  it("rejects non-PNG data", () => {
    expect(() => parsePngSize(Buffer.from("not a png"))).toThrow(/valid PNG/);
    expect(() => parsePngSize(Buffer.from("[object Object]"))).toThrow(/valid PNG/);
    expect(() => parsePngSize(null)).toThrow();
  });
});

describe("HiDPI coordinate mapping", () => {
  it("is identity when screenshot and input space match", () => {
    const size = { width: 1920, height: 1080 };
    expect(mapImagePointToScreen({ x: 100, y: 200 }, size, size)).toEqual({ x: 100, y: 200 });
  });

  it("maps screenshot pixels to a smaller input space (2x display)", () => {
    const image = { width: 3840, height: 2160 };
    const screen = { width: 1920, height: 1080 };
    expect(mapImagePointToScreen({ x: 1000, y: 500 }, image, screen)).toEqual({ x: 500, y: 250 });
    expect(mapImagePointToScreen({ x: 3839, y: 2159 }, image, screen)).toEqual({ x: 1919, y: 1079 });
  });

  it("maps screenshot pixels to a larger input space", () => {
    const image = { width: 1920, height: 1080 };
    const screen = { width: 3840, height: 2160 };
    expect(mapImagePointToScreen({ x: 100, y: 200 }, image, screen)).toEqual({ x: 200, y: 400 });
  });

  it("clamps points to the screen and rejects missing measurements", () => {
    const image = { width: 100, height: 100 };
    const screen = { width: 100, height: 100 };
    expect(mapImagePointToScreen({ x: -5, y: 500 }, image, screen)).toEqual({ x: 0, y: 99 });
    expect(() => mapImagePointToScreen({ x: 1, y: 1 }, null, screen)).toThrow();
  });
});

describe("key combos", () => {
  it("parses aliases and separators", () => {
    expect(parseKeyCombo("Ctrl + Shift+C")).toEqual(["ctrl", "shift", "c"]);
    expect(parseKeyCombo("command+option+esc")).toEqual(["cmd", "alt", "escape"]);
    expect(parseKeyCombo("return")).toEqual(["enter"]);
    expect(KEY_ALIASES.control).toBe("ctrl");
  });

  it.each([
    ["enter", 83],
    ["return", 83],
    ["tab", 50],
    ["escape", 0],
    ["esc", 0],
    ["backspace", 41],
    ["delete", 64],
    ["up", 99],
    ["down", 120],
    ["left", 119],
    ["right", 121],
    ["home", 43],
    ["end", 65],
    ["pageup", 44],
    ["pagedown", 66],
    ["f1", 1],
    ["space", 116],
    ["0", 38],
    ["1", 29],
    ["9", 37],
    ["a", 72],
    ["c", 90],
  ])("maps %s to the real nut-js Key member (Escape=0 is not falsy-skipped)", (name, value) => {
    expect(resolveKeyName(name, Key, "linux")).toBe(value);
  });

  it("maps modifiers, including cmd by platform", () => {
    expect(resolveKeyName("ctrl", Key, "linux")).toBe(104);
    expect(resolveKeyName("alt", Key, "linux")).toBe(108);
    expect(resolveKeyName("shift", Key, "linux")).toBe(87);
    expect(resolveKeyName("cmd", Key, "darwin")).toBe(107);
    expect(resolveKeyName("command", Key, "win32")).toBe(106);
    expect(resolveKeyName("super", Key, "linux")).toBe(105);
  });

  it("throws for unknown key names", () => {
    expect(() => resolveKeyName("doesnotexist", Key, "linux")).toThrow(/unknown key/);
    expect(resolveKeyName("escape", Key, "linux")).toBe(0);
  });
});

describe("pressKeyCombo", () => {
  function recorder() {
    const calls = [];
    return {
      calls,
      keyboard: {
        async pressKey(k) {
          calls.push(["press", k]);
        },
        async releaseKey(k) {
          calls.push(["release", k]);
        },
      },
    };
  }

  it("presses modifiers then key, and releases every key in reverse", async () => {
    const { calls, keyboard } = recorder();
    await pressKeyCombo(keyboard, "ctrl+shift+c", Key, "linux");
    expect(calls).toEqual([
      ["press", 104],
      ["press", 87],
      ["press", 90],
      ["release", 90],
      ["release", 87],
      ["release", 104],
    ]);
  });

  it("releases keys even when pressing a later key fails", async () => {
    const calls = [];
    const keyboard = {
      async pressKey(k) {
        calls.push(["press", k]);
        if (k === 90) throw new Error("boom");
      },
      async releaseKey(k) {
        calls.push(["release", k]);
      },
    };
    await expect(pressKeyCombo(keyboard, "ctrl+c", Key, "linux")).rejects.toThrow("boom");
    expect(calls).toEqual([
      ["press", 104],
      ["press", 90],
      ["release", 104],
    ]);
  });

  it("rejects an unparseable combo", async () => {
    const { keyboard } = recorder();
    await expect(pressKeyCombo(keyboard, "  ", Key, "linux")).rejects.toThrow();
  });
});
