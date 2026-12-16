// Screen driver: real driver uses Electron desktopCapturer (screenshots) and
// @nut-tree-fork/nut-js (input). Tests use a fake driver, so no native code or
// display is needed in CI.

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

export function createNutDriver({ desktopCapturer, screen } = {}) {
  return {
    async screenshot() {
      const display = screen.getPrimaryDisplay();
      const sources = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: display.size,
      });
      const source =
        sources.find((s) => s.display_id === String(display.id)) || sources[0];
      if (!source || !source.thumbnail || source.thumbnail.length === 0) {
        throw new Error("could not capture the screen");
      }
      return { base64: source.thumbnail.toString("base64"), size: display.size };
    },
    async getScreenSize() {
      const { screen: nutScreen } = await loadNut();
      return { width: await nutScreen.width(), height: await nutScreen.height() };
    },
    async execute(action) {
      const { mouse, keyboard, Button, Key } = await loadNut();
      const keyFor = (name) => {
        const upper = name.toUpperCase();
        if (Key[upper]) return Key[upper];
        if (name.length === 1) return name; // single characters are typed as-is
        throw new Error(`unknown key "${name}"`);
      };
      switch (action.type) {
        case "click":
        case "double_click":
        case "right_click": {
          await mouse.setPosition({ x: action.x, y: action.y });
          const button = action.type === "right_click" ? Button.RIGHT : Button.LEFT;
          await mouse.click(button);
          if (action.type === "double_click") await mouse.click(Button.LEFT);
          return;
        }
        case "type":
          await keyboard.type(action.text);
          return;
        case "key": {
          const parts = parseKeyCombo(action.key);
          const main = keyFor(parts[parts.length - 1]);
          const mods = parts.slice(0, -1).map(keyFor);
          await keyboard.pressKey(...mods, main);
          return;
        }
        case "scroll":
          await mouse.scrollAmount(action.direction === "up" ? action.amount : -action.amount);
          return;
        case "wait":
          return;
        default:
          throw new Error(`driver cannot execute action "${action.type}"`);
      }
    },
  };
}
