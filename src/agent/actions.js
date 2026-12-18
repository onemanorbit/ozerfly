// Screen driver: real driver uses Electron desktopCapturer (screenshots) and
// @nut-tree-fork/nut-js (input). Tests use a fake driver, so no native code or
// display is needed for unit tests. The real driver is exercised in CI by
// tests/real/harness.js on an X11 virtual display (and on Windows).

export function createFakeDriver() {
  const calls = [];
  return {
    calls,
    screenshotCount: 0,
    async screenshot() {
      this.screenshotCount += 1;
      calls.push({ kind: "screenshot" });
      // 1x1 transparent PNG
      return {
        base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
        size: { width: 1280, height: 800 },
      };
    },
    async execute(action) {
      calls.push({ kind: "execute", action });
    },
    async getScreenSize() {
      return { width: 1280, height: 800 };
    },
  };
}

// Lazy import so nothing native is loaded until a real task runs.
let nutModule = null;
async function loadNut() {
  if (!nutModule) {
    const mod = await import("@nut-tree-fork/nut-js");
    nutModule = mod.default ?? mod;
  }
  return nutModule;
}

// Screenshots are downscaled and encoded as JPEG with Electron's own
// nativeImage, so no extra native dependency has to ship with the app.
export const SCREENSHOT_MAX_SIDE = 1280;
export const SCREENSHOT_JPEG_QUALITY = 70;

export function encodeScreenshot(image, { maxSide = SCREENSHOT_MAX_SIDE, quality = SCREENSHOT_JPEG_QUALITY } = {}) {
  if (!image || typeof image.getSize !== "function") {
    throw new Error("no screenshot image");
  }
  const { width, height } = image.getSize();
  if (!width || !height) throw new Error("screenshot has zero size");
  const longest = Math.max(width, height);
  const scaled = longest > maxSide
    ? image.resize({
        width: Math.round((width * maxSide) / longest),
        height: Math.round((height * maxSide) / longest),
        quality: "good",
      })
    : image;
  const size = scaled.getSize();
  return { base64: scaled.toJPEG(quality).toString("base64"), size };
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Read the pixel dimensions straight from the PNG header, so the size reported
// to the model is the same space as the coordinates it reads from the image.
export function parsePngSize(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error("screenshot is not a valid PNG");
  }
  if (buffer.toString("ascii", 12, 16) !== "IHDR") {
    throw new Error("screenshot PNG has no IHDR chunk");
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (!width || !height) throw new Error("screenshot PNG has zero size");
  return { width, height };
}

// Map a point in screenshot pixels to the input driver's coordinate space.
// The screenshot and the driver (nut-js) may use different units on scaled
// displays (e.g. a 2x screenshot on a 3840x2160 panel, or points on macOS);
// over one display the mapping is linear. Clamp to the screen.
export function mapImagePointToScreen(point, imageSize, screenSize) {
  if (!imageSize || !imageSize.width || !imageSize.height) {
    throw new Error("no screenshot size available");
  }
  const x = Math.round((Number(point.x) * screenSize.width) / imageSize.width);
  const y = Math.round((Number(point.y) * screenSize.height) / imageSize.height);
  return {
    x: Math.min(screenSize.width - 1, Math.max(0, x)),
    y: Math.min(screenSize.height - 1, Math.max(0, y)),
  };
}

export const KEY_ALIASES = {
  command: "cmd",
  option: "alt",
  control: "ctrl",
  return: "enter",
  esc: "escape",
  del: "delete",
};

export function parseKeyCombo(combo) {
  return combo
    .split(/[\s+]+/)
    .filter(Boolean)
    .map((k) => KEY_ALIASES[k.toLowerCase()] || k.toLowerCase());
}

// Names accepted in key combos, mapped to @nut-tree-fork/nut-js Key members.
// Note: Key.Escape is 0, so callers must test membership, never truthiness.
const KEY_MEMBER_BY_NAME = {
  enter: "Return",
  numpad_enter: "Enter",
  tab: "Tab",
  escape: "Escape",
  ctrl: "LeftControl",
  alt: "LeftAlt",
  shift: "LeftShift",
  space: "Space",
  backspace: "Backspace",
  delete: "Delete",
  insert: "Insert",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
  capslock: "CapsLock",
  printscreen: "Print",
  menu: "Menu",
  up: "Up",
  down: "Down",
  left: "Left",
  right: "Right",
  minus: "Minus",
  equal: "Equal",
  comma: "Comma",
  period: "Period",
  slash: "Slash",
  semicolon: "Semicolon",
  quote: "Quote",
  grave: "Grave",
  leftbracket: "LeftBracket",
  rightbracket: "RightBracket",
  backslash: "Backslash",
};

for (let i = 1; i <= 24; i++) KEY_MEMBER_BY_NAME[`f${i}`] = `F${i}`;
for (const ch of "abcdefghijklmnopqrstuvwxyz") KEY_MEMBER_BY_NAME[ch] = ch.toUpperCase();
for (let d = 0; d <= 9; d++) KEY_MEMBER_BY_NAME[String(d)] = `Num${d}`;

const CMD_NAMES = new Set(["cmd", "command", "meta", "super", "win", "windows"]);
const PUNCTUATION = {
  "-": "Minus",
  "=": "Equal",
  ",": "Comma",
  ".": "Period",
  "/": "Slash",
  ";": "Semicolon",
  "'": "Quote",
  "`": "Grave",
  "[": "LeftBracket",
  "]": "RightBracket",
  "\\": "Backslash",
};

export function resolveKeyName(name, Key, platform = process.platform) {
  const raw = String(name).toLowerCase();
  const lower = KEY_ALIASES[raw] || raw;
  let member;
  if (CMD_NAMES.has(lower)) {
    member = platform === "darwin" ? "LeftCmd" : platform === "win32" ? "LeftWin" : "LeftSuper";
  } else if (PUNCTUATION[lower]) {
    member = PUNCTUATION[lower];
  } else {
    member = KEY_MEMBER_BY_NAME[lower];
  }
  // `in` checks key presence; Key.Escape === 0 must not be treated as missing.
  if (!member || !(member in Key)) {
    throw new Error(`unknown key "${name}"`);
  }
  return Key[member];
}

// Press a key combo and release every key afterwards, even if pressing fails.
export async function pressKeyCombo(keyboard, combo, Key, platform = process.platform) {
  const parts = parseKeyCombo(combo);
  if (parts.length === 0) throw new Error("empty key combo");
  const keys = parts.map((part) => resolveKeyName(part, Key, platform));
  const pressed = [];
  try {
    for (const key of keys) {
      await keyboard.pressKey(key);
      pressed.push(key);
    }
  } finally {
    for (const key of [...pressed].reverse()) {
      try {
        await keyboard.releaseKey(key);
      } catch {
        // Keep releasing the remaining keys.
      }
    }
  }
}

export function createNutDriver({ desktopCapturer, screen, platform = process.platform } = {}) {
  let lastImageSize = null;

  async function nutScreenSize(nutScreen) {
    return { width: await nutScreen.width(), height: await nutScreen.height() };
  }

  return {
    async screenshot() {
      const display = screen.getPrimaryDisplay();
      const scale = display.scaleFactor || 1;
      const sources = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: {
          width: Math.round(display.size.width * scale),
          height: Math.round(display.size.height * scale),
        },
      });
      const source =
        sources.find((s) => s.display_id === String(display.id)) || sources[0];
      const thumbnail = source?.thumbnail;
      if (!thumbnail || thumbnail.isEmpty()) {
        throw new Error("could not capture the screen");
      }
      const shot = encodeScreenshot(thumbnail);
      lastImageSize = shot.size;
      return { base64: shot.base64, size: shot.size, mime: "image/jpeg" };
    },
    async getScreenSize() {
      const { screen: nutScreen } = await loadNut();
      return nutScreenSize(nutScreen);
    },
    async execute(action) {
      const { mouse, keyboard, Button, Key, screen: nutScreen } = await loadNut();
      if (keyboard?.config) keyboard.config.autoDelayMs = 10;
      if (mouse?.config) mouse.config.autoDelayMs = 10;
      switch (action.type) {
        case "click":
        case "double_click":
        case "right_click": {
          const target = await nutScreenSize(nutScreen);
          const pos = mapImagePointToScreen(
            { x: action.x, y: action.y },
            lastImageSize || target,
            target,
          );
          await mouse.setPosition(pos);
          if (action.type === "right_click") await mouse.rightClick();
          else if (action.type === "double_click") await mouse.doubleClick(Button.LEFT);
          else await mouse.leftClick();
          return;
        }
        case "type":
          await keyboard.type(action.text);
          return;
        case "key":
          await pressKeyCombo(keyboard, action.key, Key, platform);
          return;
        case "scroll":
          if (action.direction === "up") await mouse.scrollUp(action.amount);
          else await mouse.scrollDown(action.amount);
          return;
        case "wait":
          return;
        default:
          throw new Error(`driver cannot execute action "${action.type}"`);
      }
    },
  };
}
