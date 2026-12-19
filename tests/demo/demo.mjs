// Record a real demo GIF of the packaged Ozerfly app completing a real task
// with a real NVIDIA vision model. Runs inside tests/demo/run-demo.sh under
// Xvfb + openbox + dbus/gnome-keyring.
//
// Outputs:
//   docs/demo.gif  (under 5 MB)
//   docs/demo.mp4  (raw recording, uploaded as a CI artifact for debugging)

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";

const APPIMAGE = process.env.OZERFLY_DEMO_APPIMAGE;
const API_KEY = process.env.NVIDIA_API_KEY || "";
const MODEL = process.env.OZERFLY_DEMO_MODEL || "nvidia/nemotron-3.5-super-vl-120b-a12b";
const PROVIDER = "nvidia";
const BASE_URL = "https://integrate.api.nvidia.com/v1";
const TASK = process.env.OZERFLY_DEMO_TASK || "Open the text editor and type hello from Ozerfly";
const EXPECTED_TEXT = /hello from ozerfly/i;
const PORT_CDP = 9222;
const SCREEN = { width: 1280, height: 800 };
const MAX_GIF_BYTES = 5 * 1024 * 1024;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let appChild = null;
let mousepadChild = null;
let ffmpegChild = null;
let appOut = "";

function log(...args) {
  console.log("[demo]", ...args);
}

function cleanup() {
  for (const [name, child] of [["ffmpeg", ffmpegChild], ["app", appChild], ["mousepad", mousepadChild]]) {
    try {
      if (child && child.exitCode === null) {
        child.kill("SIGTERM");
        log("stopped", name);
      }
    } catch {
      // ignore
    }
  }
}

async function waitForCdp(timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = "";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT_CDP}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === "page" && /index\.html/.test(t.url || ""));
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch (err) {
      lastErr = err.message;
    }
    await sleep(500);
  }
  throw new Error(`packaged app CDP not reachable on :${PORT_CDP} (${lastErr})`);
}

function connectCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let msgId = 0;
    const pending = new Map();
    ws.addEventListener("message", (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    });
    ws.addEventListener("error", () => reject(new Error("CDP websocket error")));
    ws.addEventListener("open", () => {
      resolve({
        send(method, params = {}) {
          return new Promise((res2, rej2) => {
            const id = ++msgId;
            pending.set(id, (msg) => {
              if (msg.error) rej2(new Error(`${method}: ${msg.error.message}`));
              else res2(msg.result);
            });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        async eval(expression) {
          const r = await this.send("Runtime.evaluate", {
            expression,
            awaitPromise: true,
            returnByValue: true,
          });
          if (r.exceptionDetails) {
            throw new Error(`renderer exception: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
          }
          return r.result?.value;
        },
        close() { try { ws.close(); } catch { /* ignore */ } },
      });
    });
  });
}

function xdo(args) {
  return execFileSync("xdotool", args, { env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

async function findWindow(patterns, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const pat of patterns) {
      try {
        const out = xdo(["search", "--onlyvisible", ...pat]).split("\n").filter(Boolean);
        if (out.length) return out[out.length - 1];
      } catch {
        // not found with this pattern yet
      }
    }
    await sleep(300);
  }
  return null;
}

function stopFfmpeg() {
  return new Promise((resolve) => {
    if (!ffmpegChild || ffmpegChild.exitCode !== null) return resolve();
    try { ffmpegChild.kill("SIGINT"); } catch { /* ignore */ }
    const timer = setTimeout(() => {
      try { ffmpegChild?.kill("SIGKILL"); } catch { /* ignore */ }
      resolve();
    }, 8000);
    ffmpegChild.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function convertGif() {
  const candidates = [
    { width: 800, fps: 8 },
    { width: 720, fps: 8 },
    { width: 640, fps: 6 },
    { width: 560, fps: 6 },
    { width: 480, fps: 5 },
    { width: 420, fps: 4 },
  ];
  const palette = "docs/.palette.png";
  const dst = "docs/demo.gif";
  const tmp = "docs/.demo-opt.gif";
  for (const { width, fps } of candidates) {
    const filter = `fps=${fps},scale=${width}:-1:flags=lanczos`;
    execFileSync("ffmpeg", [
      "-y", "-loglevel", "error", "-i", "docs/demo.mp4",
      "-vf", `${filter},palettegen=stats_mode=diff`, palette,
    ], { stdio: "inherit" });
    execFileSync("ffmpeg", [
      "-y", "-loglevel", "error", "-i", "docs/demo.mp4", "-i", palette,
      "-lavfi", `${filter}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle`,
      dst,
    ], { stdio: "inherit" });
    try {
      execFileSync("gifsicle", ["-O3", "--lossy=80", "-o", tmp, dst], { stdio: ["ignore", "ignore", "inherit"] });
      fs.renameSync(tmp, dst);
    } catch {
      // gifsicle not available or failed; keep the ffmpeg GIF
    }
    const size = fs.statSync(dst).size;
    log(`gif candidate ${width}px @ ${fps}fps -> ${(size / 1024 / 1024).toFixed(2)} MB`);
    if (size < MAX_GIF_BYTES) {
      try { fs.unlinkSync(palette); } catch { /* ignore */ }
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
      return size;
    }
  }
  try { fs.unlinkSync(palette); } catch { /* ignore */ }
  try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  throw new Error(`could not make docs/demo.gif under 5 MB (last: ${fs.statSync(dst).size} bytes)`);
}

async function main() {
  if (!APPIMAGE || !fs.existsSync(APPIMAGE)) {
    throw new Error(`OZERFLY_DEMO_APPIMAGE must point at the packaged AppImage (got: ${APPIMAGE || "unset"})`);
  }
  if (!API_KEY) throw new Error("NVIDIA_API_KEY is required to record the demo");
  fs.mkdirSync("docs", { recursive: true });
  for (const old of ["docs/demo.gif", "docs/demo.mp4", "docs/.palette.png", "docs/.demo-opt.gif"]) {
    try { fs.unlinkSync(old); } catch { /* ignore */ }
  }

  // 1. Launch the packaged app with a real libsecret keychain.
  const args = [
    "--appimage-extract-and-run",
    "--password-store=gnome-libsecret",
    "--no-sandbox",
    `--remote-debugging-port=${PORT_CDP}`,
    "--remote-allow-origins=*",
  ];
  log("launching", APPIMAGE);
  appChild = spawn(APPIMAGE, args, { stdio: ["ignore", "pipe", "pipe"] });
  appChild.stdout.on("data", (d) => { appOut += d; });
  appChild.stderr.on("data", (d) => { appOut += d; });

  // 2. Connect over CDP and save the real NVIDIA config.
  const cdp = await connectCdp(await waitForCdp());
  const readyDeadline = Date.now() + 60_000;
  let ready = false;
  while (Date.now() < readyDeadline) {
    ready = await cdp.eval(`!!(window.ozerfly && document.getElementById("save-key") && document.getElementById("provider"))`);
    if (ready) break;
    await sleep(300);
  }
  if (!ready) throw new Error("packaged app renderer never became ready");

  await cdp.eval(`(() => {
    const set = (id, v) => {
      const e = document.getElementById(id);
      e.value = v;
      e.dispatchEvent(new Event("input", { bubbles: true }));
      e.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const prov = document.getElementById("provider");
    prov.value = ${JSON.stringify(PROVIDER)};
    prov.dispatchEvent(new Event("change", { bubbles: true }));
    set("baseurl", ${JSON.stringify(BASE_URL)});
    set("model", ${JSON.stringify(MODEL)});
    set("apikey", ${JSON.stringify(API_KEY)});
    document.getElementById("save-key").click();
  })()`);
  let state = null;
  const saveDeadline = Date.now() + 20_000;
  while (Date.now() < saveDeadline) {
    state = await cdp.eval("window.ozerfly.getState()");
    if (state?.hasKey === true && state?.config?.model === MODEL) break;
    await sleep(500);
  }
  if (state?.hasKey !== true) throw new Error("demo config/key was not saved");
  log("saved config for", MODEL, "via UI");

  // 3. Open the text editor and arrange both windows side by side.
  mousepadChild = spawn("mousepad", [], { stdio: "ignore" });
  const appWin = await findWindow([["--name", "Ozerfly"], ["--class", "[Oo]zerfly"], ["--classname", "[Oo]zerfly"]]);
  const mpWin = await findWindow([["--class", "[Mm]ousepad"], ["--name", "Mousepad"]]);
  log("windows:", { appWin, mpWin });
  if (appWin) {
    try {
      xdo(["windowsize", appWin, "500", "760"]);
      xdo(["windowmove", appWin, "30", "20"]);
    } catch (err) { log("could not place app window:", err.message); }
  }
  if (mpWin) {
    try {
      xdo(["windowsize", mpWin, "700", "700"]);
      xdo(["windowmove", mpWin, "550", "60"]);
      xdo(["windowactivate", "--sync", mpWin]);
    } catch (err) { log("could not place editor window:", err.message); }
  }
  await sleep(1000);

  // 4. Start recording, then run the task through the real UI.
  const display = process.env.DISPLAY || ":99";
  const input = display.includes(".") ? `${display}+0,0` : `${display}.0+0,0`;
  let ffmpegErr = "";
  ffmpegChild = spawn("ffmpeg", [
    "-y", "-loglevel", "error",
    "-f", "x11grab", "-framerate", "10",
    "-video_size", `${SCREEN.width}x${SCREEN.height}`,
    "-i", input,
    "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23", "-pix_fmt", "yuv420p",
    "docs/demo.mp4",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  ffmpegChild.stderr.on("data", (d) => { ffmpegErr += d; });
  await sleep(1000);

  log("running task:", TASK);
  await cdp.eval(`(() => {
    document.getElementById("task").value = ${JSON.stringify(TASK)};
    document.getElementById("run").click();
  })()`);

  // 5. Wait for the task to finish (approving if the model ever asks).
  const deadline = Date.now() + 300_000;
  let started = false;
  let finished = false;
  let approvals = 0;
  let lastUi = null;
  while (Date.now() < deadline) {
    const ui = await cdp.eval(`({
      approvalVisible: !document.getElementById("approval").classList.contains("hidden"),
      running: document.getElementById("run").disabled,
      log: document.getElementById("log").textContent,
    })`);
    if (ui.running) started = true;
    if (ui.approvalVisible) {
      await cdp.eval(`document.getElementById("approve").click()`);
      approvals += 1;
      log("approved action #" + approvals);
      await sleep(600);
    }
    if (started && !ui.running) {
      finished = true;
      if (/Done:/.test(ui.log)) break;
    }
    lastUi = ui;
    await sleep(500);
  }
  if (!finished) {
    log("app output tail:", appOut.slice(-2000));
    throw new Error(`task did not finish within 300s; last UI: ${JSON.stringify(lastUi)}`);
  }
  const uiLog = await cdp.eval(`document.getElementById("log").textContent`);
  log("task log tail:", uiLog.slice(-600));
  if (!/Done:/.test(uiLog)) throw new Error(`task ended without Done: ${uiLog.slice(-1000)}`);
  log("task finished; approvals:", approvals);
  await sleep(2500);

  // 6. Stop recording and verify the editor really contains the typed text.
  await stopFfmpeg();
  if (ffmpegErr.trim()) log("ffmpeg stderr:", ffmpegErr.slice(-1000));
  if (!fs.existsSync("docs/demo.mp4") || fs.statSync("docs/demo.mp4").size === 0) {
    throw new Error("recording produced no docs/demo.mp4");
  }
  const mpWin2 = mpWin || await findWindow([["--class", "[Mm]ousepad"], ["--name", "Mousepad"]], 3000);
  if (!mpWin2) throw new Error("editor window not found for verification");
  try {
    xdo(["windowactivate", "--sync", mpWin2]);
    xdo(["mousemove", "--window", mpWin2, "200", "200", "click", "1"]);
    await sleep(300);
    xdo(["key", "--clearmodifiers", "ctrl+a"]);
    await sleep(150);
    xdo(["key", "--clearmodifiers", "ctrl+c"]);
    await sleep(400);
    const clip = execFileSync("xclip", ["-selection", "clipboard", "-o"], { encoding: "utf8", timeout: 5000 });
    log("editor clipboard:", JSON.stringify(clip.slice(0, 400)));
    if (!EXPECTED_TEXT.test(clip)) {
      throw new Error(`editor text did not contain expected demo text: ${JSON.stringify(clip.slice(0, 400))}`);
    }
  } catch (err) {
    throw new Error(`could not verify typed editor text: ${err.message}`);
  }
  log("verified the real editor contains the typed task text");
  cdp.close();

  // 7. Convert to a GIF under 5 MB.
  const gifBytes = convertGif();
  log(`docs/demo.gif ready (${gifBytes} bytes), docs/demo.mp4 (${fs.statSync("docs/demo.mp4").size} bytes)`);
}

main()
  .then(() => {
    cleanup();
    process.exit(0);
  })
  .catch((err) => {
    console.error("[demo] FAILED:", err.message);
    console.error("[demo] app output tail:", appOut.slice(-3000) || "(none)");
    cleanup();
    process.exit(1);
  });
