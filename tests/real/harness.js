// Real-driver integration test. Runs inside Electron (main process) with a real
// display: takes a screenshot with desktopCapturer and drives the test window
// with @nut-tree-fork/nut-js (real mouse and keyboard). Verifies:
//   - the screenshot is a valid PNG of the real screen (pixels change with the window)
//   - click, typing, Enter, Ctrl shortcuts and scroll reach the window
//   - coordinates are mapped correctly on scaled (HiDPI) displays
// Run: npx electron tests/real/harness.js
// Linux CI runs it under Xvfb at scale 1 and at --force-device-scale-factor=2.

import { app, BrowserWindow, desktopCapturer, nativeImage, screen } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createNutDriver, parsePngSize } from "../../src/agent/actions.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCALE = Number(process.env.OZERFLY_TEST_SCALE || "1");
const IS_LINUX = process.platform === "linux";

if (SCALE > 1) {
  app.commandLine.appendSwitch("force-device-scale-factor", String(SCALE));
}
app.disableHardwareAcceleration();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function assert(cond, message) {
  if (!cond) throw new Error(`assertion failed: ${message}`);
}

async function waitFor(fn, label, { timeout = 5000, interval = 50 } = {}) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    // eslint-disable-next-line no-await-in-loop
    last = await fn();
    if (last) return last;
    // eslint-disable-next-line no-await-in-loop
    await sleep(interval);
  }
  throw new Error(`timed out waiting for ${label}`);
}

function channelStats(pngBuffer) {
  const img = nativeImage.createFromBuffer(pngBuffer);
  assert(!img.isEmpty(), "PNG should decode with nativeImage");
  const bmp = img.toBitmap();
  const counts = [0, 0, 0];
  let total = 0;
  for (let i = 0; i + 3 < bmp.length; i += 4) {
    const c0 = bmp[i];
    const c1 = bmp[i + 1];
    const c2 = bmp[i + 2];
    const max = Math.max(c0, c1, c2);
    const min = Math.min(c0, c1, c2);
    if (max > 150 && min < 80) {
      if (max === c0) counts[0] += 1;
      else if (max === c1) counts[1] += 1;
      else counts[2] += 1;
    }
    total += 1;
  }
  const dominant = counts.indexOf(Math.max(...counts));
  return { counts, dominant, total, imageSize: img.getSize() };
}

async function main() {
  await app.whenReady();
  const display = screen.getPrimaryDisplay();
  const win = new BrowserWindow({
    x: 0,
    y: 0,
    width: 540,
    height: 360,
    useContentSize: true,
    frame: false,
    show: true,
    alwaysOnTop: true,
    backgroundColor: "#dc1414",
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  await win.loadFile(path.join(__dirname, "window.html"));
  win.setPosition(0, 0);
  win.show();
  win.focus();
  await sleep(700);

  const driver = createNutDriver({ desktopCapturer, screen });
  const info = {
    platform: process.platform,
    scaleSetting: SCALE,
    display: { size: display.size, scaleFactor: display.scaleFactor, bounds: display.bounds },
  };

  const rects = await win.webContents.executeJavaScript(`(() => {
    const r = (id) => {
      const b = document.getElementById(id).getBoundingClientRect();
      return { left: b.left, top: b.top, width: b.width, height: b.height };
    };
    return { ta: r("ta"), btn: r("btn"), scroller: r("scroller"), dpr: window.devicePixelRatio };
  })()`);
  const content = win.getContentBounds();
  info.rects = rects;
  info.content = content;

  // ---- Screenshot: valid PNG of the real screen -------------------------
  const shot = await driver.screenshot();
  assert(typeof shot.base64 === "string" && shot.base64.length > 100, "screenshot returns base64");
  assert(!shot.base64.includes("[object"), "screenshot is not a stringified object");
  const png = Buffer.from(shot.base64, "base64");
  const pngSize = parsePngSize(png);
  assert(pngSize.width === shot.size.width && pngSize.height === shot.size.height, "reported size equals PNG pixel size");
  assert(png.includes(Buffer.from("IEND")), "PNG is complete (has IEND chunk)");
  const dip = display.size;
  const sf = display.scaleFactor || 1;
  const expectedPhysical = { width: Math.round(dip.width * sf), height: Math.round(dip.height * sf) };
  assert(
    pngSize.width >= dip.width && pngSize.height >= dip.height,
    `screenshot ${pngSize.width}x${pngSize.height} is at least display size ${dip.width}x${dip.height}`,
  );
  const aspectPng = pngSize.width / pngSize.height;
  const aspectDip = dip.width / dip.height;
  assert(Math.abs(aspectPng - aspectDip) < 0.03, `screenshot aspect ${aspectPng} matches display aspect ${aspectDip}`);
  info.screenshot = { pngSize, dip, scaleFactor: sf, expectedPhysical };

  // The screenshot must show the live screen: changing the window background
  // must change the dominant screen colour in the capture.
  const redStats = channelStats(png);
  await win.webContents.executeJavaScript(`window.__setBackground("rgb(20, 20, 220)")`);
  await sleep(450);
  const shot2 = await driver.screenshot();
  const png2 = Buffer.from(shot2.base64, "base64");
  const blueStats = channelStats(png2);
  assert(redStats.total > 0 && blueStats.total > 0, "decoded screenshots have pixels");
  assert(Math.max(...redStats.counts) > redStats.total * 0.05, "red window shows many red pixels on screen");
  assert(Math.max(...blueStats.counts) > blueStats.total * 0.05, "blue window shows many blue pixels on screen");
  assert(redStats.dominant !== blueStats.dominant, "screen colour changed between captures (screenshot is live)");
  info.colorCheck = { red: redStats.counts, blue: blueStats.counts };

  function dipToImage(dipX, dipY, imgSize) {
    return {
      x: Math.round(((dipX - display.bounds.x) * imgSize.width) / dip.width),
      y: Math.round(((dipY - display.bounds.y) * imgSize.height) / dip.height),
    };
  }

  const results = { screenshot: "ok" };

  // ---- Click on the textarea --------------------------------------------
  const taCenter = {
    x: content.x + rects.ta.left + rects.ta.width / 2,
    y: content.y + rects.ta.top + rects.ta.height / 2,
  };
  await driver.execute({ type: "click", ...dipToImage(taCenter.x, taCenter.y, pngSize) });
  await waitFor(
    async () => (await win.webContents.executeJavaScript("window.__events.some(e => e.type === 'mousedown')")),
    "textarea mousedown",
  );
  const clickEv = await win.webContents.executeJavaScript("window.__events.find(e => e.type === 'mousedown')");
  const expectedClient = { x: rects.ta.left + rects.ta.width / 2, y: rects.ta.top + rects.ta.height / 2 };
  assert(
    Math.abs(clickEv.x - expectedClient.x) <= 8 && Math.abs(clickEv.y - expectedClient.y) <= 8,
    `click landed at (${clickEv.x}, ${clickEv.y}), expected ~(${expectedClient.x}, ${expectedClient.y})`,
  );
  results.click = `at (${clickEv.x}, ${clickEv.y})`;

  // ---- Typing ------------------------------------------------------------
  await win.webContents.executeJavaScript("window.__resetEvents()");
  await driver.execute({ type: "type", text: "hello" });
  await waitFor(
    () => win.webContents.executeJavaScript("document.getElementById('ta').value === 'hello'"),
    "typed text in textarea",
  );
  const typedEvents = await win.webContents.executeJavaScript("window.__events");
  const typedKeys = typedEvents.filter((e) => e.type === "keydown").map((e) => e.key).join("");
  assert(typedKeys === "hello", `keydown events were "${typedKeys}"`);
  results.type = typedKeys;

  // ---- Enter -------------------------------------------------------------
  await win.webContents.executeJavaScript("window.__resetEvents()");
  await driver.execute({ type: "key", key: "enter" });
  await waitFor(
    () => win.webContents.executeJavaScript("document.getElementById('ta').value === 'hello\\n'"),
    "Enter key inserts newline",
  );
  const enterEvents = await win.webContents.executeJavaScript("window.__events.filter(e => e.type === 'keydown')");
  assert(enterEvents.some((e) => e.key === "Enter"), "Enter keydown event reaches the window");
  results.enter = "ok";

  // ---- Ctrl+A, then type a char to prove no key is left held -------------
  await win.webContents.executeJavaScript("window.__resetEvents()");
  await driver.execute({ type: "key", key: "ctrl+a" });
  await waitFor(
    () => win.webContents.executeJavaScript(
      "(() => { const t = document.getElementById('ta'); return t.selectionStart === 0 && t.selectionEnd === t.value.length && t.value.length === 6; })()",
    ),
    "Ctrl+A selects the textarea contents",
  );
  const ctrlEvents = await win.webContents.executeJavaScript("window.__events.filter(e => e.type === 'keydown')");
  assert(ctrlEvents.some((e) => e.key === "a" && e.ctrlKey === true), "Ctrl+A keydown carries ctrlKey");
  await driver.execute({ type: "type", text: "z" });
  await waitFor(
    () => win.webContents.executeJavaScript("document.getElementById('ta').value === 'z'"),
    "typing z replaces selection (Ctrl was released)",
  );
  results.ctrlShortcut = "ok";
  results.keyRelease = "ok";

  // ---- Click on the button ------------------------------------------------
  await win.webContents.executeJavaScript("window.__resetEvents()");
  const btnCenter = {
    x: content.x + rects.btn.left + rects.btn.width / 2,
    y: content.y + rects.btn.top + rects.btn.height / 2,
  };
  await driver.execute({ type: "click", ...dipToImage(btnCenter.x, btnCenter.y, pngSize) });
  await waitFor(
    () => win.webContents.executeJavaScript("window.__state.btnClicks === 1"),
    "button receives click",
  );
  const btnClick = await win.webContents.executeJavaScript("window.__events.find(e => e.type === 'mousedown')");
  const expectedBtn = { x: rects.btn.left + rects.btn.width / 2, y: rects.btn.top + rects.btn.height / 2 };
  assert(
    Math.abs(btnClick.x - expectedBtn.x) <= 8 && Math.abs(btnClick.y - expectedBtn.y) <= 8,
    `button click at (${btnClick.x}, ${btnClick.y}), expected ~(${expectedBtn.x}, ${expectedBtn.y})`,
  );
  results.buttonClick = `at (${btnClick.x}, ${btnClick.y})`;

  // ---- Scroll -------------------------------------------------------------
  const scrollerCenter = {
    x: content.x + rects.scroller.left + rects.scroller.width / 2,
    y: content.y + rects.scroller.top + rects.scroller.height / 2,
  };
  await driver.execute({ type: "click", ...dipToImage(scrollerCenter.x, scrollerCenter.y, pngSize) });
  await win.webContents.executeJavaScript("window.__resetEvents()");
  await driver.execute({ type: "scroll", direction: "down", amount: 3 });
  await waitFor(
    () => win.webContents.executeJavaScript(
      "window.__events.some(e => e.type === 'wheel' && e.deltaY !== 0) && document.getElementById('scroller').scrollTop > 0",
    ),
    "scroll down reaches the window",
  );
  const wheel = await win.webContents.executeJavaScript("window.__events.find(e => e.type === 'wheel')");
  const scrollTop = await win.webContents.executeJavaScript("document.getElementById('scroller').scrollTop");
  results.scroll = `deltaY=${wheel.deltaY}, scrollTop=${Math.round(scrollTop)}`;

  console.log("REAL_DRIVER_INFO", JSON.stringify({ ...info, results }));
  console.log("OZERFLY_REAL_DRIVER_OK", JSON.stringify(results));
  win.destroy();
  app.exit(0);
}

const watchdog = setTimeout(() => {
  console.error("OZERFLY_REAL_DRIVER_FAIL watchdog timeout");
  app.exit(3);
}, 90000);

main().catch((err) => {
  clearTimeout(watchdog);
  console.error("OZERFLY_REAL_DRIVER_FAIL", err && err.stack ? err.stack : err);
  app.exit(1);
});
