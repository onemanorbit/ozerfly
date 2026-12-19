// End-to-end test for the PACKAGED Ozerfly app.
//
// What it proves, in one run:
//   1. The packaged app starts on a real X11 display with a window manager.
//   2. safeStorage works against a REAL OS keychain (dbus + gnome-keyring):
//      an API key is saved through the UI and lands encrypted on disk.
//   3. Restarting the packaged app restores provider and model from disk,
//      and provider/model can be changed without re-entering the saved key.
//   4. A task runs against a local mock OpenAI-compatible model server.
//   5. Ordinary actions run without asking (per-action prompts are off by
//      default); a sensitive action (the model marks Enter as submitting a
//      form) pauses for a click, and the test clicks Approve.
//   6. The typed text and the Enter key really arrive in ANOTHER window
//      (the target window below), via real mouse/keyboard injection.
//
// It must run inside a dbus session with an unlocked keyring and a window
// manager — see tests/e2e/run-ci.sh (CI) or the local equivalent.
//
// Usage:
//   OZERFLY_E2E_APPIMAGE=/path/to/Ozerfly-<version>.AppImage npx electron tests/e2e/e2e.js
//
// Prints OZERFLY_E2E_OK {...} and exits 0 on success, OZERFLY_E2E_FAIL and 1 otherwise.

import { app, BrowserWindow, safeStorage } from "electron";
import http from "node:http";
import net from "node:net";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const APPIMAGE = process.env.OZERFLY_E2E_APPIMAGE;
const EXTRACT = process.env.OZERFLY_E2E_EXTRACT === "1";
const TEST_KEY = "sk-e2e-test-key-do-not-use";
let PORT_CDP = 9222;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let appOut = "";
let child = null;
let server = null;
let targetWin = null;

function portInUse(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => { probe.close(); resolve(true); });
    probe.once("listening", () => probe.close(() => resolve(false)));
    probe.listen(port, "127.0.0.1");
  });
}

function cleanup(code) {
  try { child?.kill("SIGTERM"); } catch { /* ignore */ }
  try { server?.close(); } catch { /* ignore */ }
  setTimeout(() => {
    try { child?.kill("SIGKILL"); } catch { /* ignore */ }
    app.exit(code);
  }, 1500);
}

function fail(message, extra = "") {
  console.error("OZERFLY_E2E_FAIL", message);
  if (extra) console.error(String(extra).slice(-4000));
  console.error("--- packaged app output (tail) ---");
  console.error(appOut.slice(-4000) || "(no output captured)");
  cleanup(1);
}

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

function spawnApp(port) {
  const args = [];
  if (EXTRACT) args.push("--appimage-extract-and-run");
  // Headless runners have no recognised desktop environment, so Electron would
  // fall back to the insecure "basic_text" store; force the real libsecret
  // backend (what GNOME/XFCE users get automatically on real desktops).
  args.push("--password-store=gnome-libsecret");
  args.push("--no-sandbox", `--remote-debugging-port=${port}`, "--remote-allow-origins=*");
  console.log("launching", APPIMAGE, args.join(" "));
  child = spawn(APPIMAGE, args, { stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (d) => { appOut += d; });
  child.stderr.on("data", (d) => { appOut += d; });
  child.on("exit", (code, sig) => {
    if (code !== 0 && code !== null) console.error("packaged app exited early:", code, sig);
  });
  return child;
}

function stopApp() {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) {
      child = null;
      return resolve();
    }
    const timer = setTimeout(() => {
      try { child?.kill("SIGKILL"); } catch { /* ignore */ }
      resolve();
    }, 8000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    try { child.kill("SIGTERM"); } catch { clearTimeout(timer); resolve(); }
  });
}

async function waitForRenderer(cdp) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    // "Ozerfly ready" is logged at the end of renderer init(), so by the time
    // it appears the saved config has already been applied to the fields.
    const ready = await cdp.eval(
      `!!(window.ozerfly && document.getElementById("save-key") && document.getElementById("provider") &&
        document.getElementById("log") && document.getElementById("log").textContent.includes("Ozerfly ready"))`,
    );
    if (ready) return;
    await sleep(300);
  }
  throw new Error("packaged app renderer never became ready (window.ozerfly / UI missing)");
}

// ---------------------------------------------------------------------------
// Mock OpenAI-compatible model server (local, scripted).
// ---------------------------------------------------------------------------

function startMockServer(scriptFor) {
  const requests = [];
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      const index = requests.length;
      requests.push({
        url: req.url,
        auth: req.headers.authorization || "",
        body: (() => { try { return JSON.parse(body); } catch { return null; } })(),
      });
      const content = scriptFor(index);
      const payload = JSON.stringify({
        id: "chatcmpl-e2e",
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model: "e2e-model",
        choices: [
          {
            index: 0,
            message: { role: "assistant", content },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      });
      setTimeout(() => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(payload);
      }, 80);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ port: server.address().port, requests }));
  });
}

// ---------------------------------------------------------------------------
// CDP client for the packaged app's renderer (Node >= 22 global WebSocket).
// ---------------------------------------------------------------------------

async function waitForCdp(timeoutMs = 90_000, port = PORT_CDP) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = "";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === "page" && /index\.html/.test(t.url || ""));
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
      lastErr = `targets: ${JSON.stringify(targets.map((t) => t.type + " " + t.url))}`;
    } catch (err) {
      lastErr = err.message;
    }
    await sleep(500);
  }
  throw new Error(`packaged app CDP not reachable on :${port} (${lastErr})`);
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
    ws.addEventListener("error", (ev) => reject(new Error("CDP websocket error")));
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

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

app.whenReady().then(async () => {
  if (!APPIMAGE || !fs.existsSync(APPIMAGE)) {
    fail(`OZERFLY_E2E_APPIMAGE must point at the packaged AppImage (got: ${APPIMAGE || "unset"})`);
    return;
  }

  // Diagnostic: if this is false, the environment lacks a working keychain.
  // Note: Electron only picks the gnome_libsecret backend when it recognises
  // the desktop environment OR when --password-store=gnome-libsecret is passed;
  // headless CI runners have no recognised DE, so run-ci.sh passes the flag.
  console.log("harness safeStorage backend:", safeStorage.getSelectedStorageBackend?.());
  console.log("harness safeStorage.isEncryptionAvailable:", safeStorage.isEncryptionAvailable());

  // 1. Target window: the "another window" that must receive text + Enter.
  targetWin = new BrowserWindow({
    x: 60,
    y: 60,
    width: 640,
    height: 420,
    frame: false,
    title: "Ozerfly E2E target",
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  const targetHtml = [
    "<!doctype html><html><head><meta charset='utf-8'><style>",
    "html,body{margin:0;padding:0;height:100%;background:#fff}",
    "textarea{width:100%;height:100%;border:0;outline:0;font:16px monospace;box-sizing:border-box}",
    "</style></head><body><textarea id='ta'></textarea><script>",
    "window.__keys=[];document.getElementById('ta').addEventListener('keydown',function(e){window.__keys.push(e.key);});",
    "</script></body></html>",
  ].join("");
  await targetWin.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(targetHtml));
  await sleep(300);
  const bounds = targetWin.getBounds();
  const clickX = Math.round(bounds.x + bounds.width / 2);
  const clickY = Math.round(bounds.y + bounds.height / 2);
  console.log("target window", JSON.stringify(bounds), "click at", clickX, clickY);

  // 2. Mock model server: click -> type -> sensitive Enter -> done.
  const { port, requests } = await startMockServer((i) => {
    switch (i) {
      case 0: return JSON.stringify({ note: "focus the text field", action: "click", x: clickX, y: clickY });
      case 1: return JSON.stringify({ note: "type the text", action: "type", text: "hello" });
      case 2: return JSON.stringify({
        note: "submit the form",
        action: "key",
        key: "enter",
        sensitive: true,
        reason: "submits the form",
      });
      default: return JSON.stringify({ note: "typed hello and pressed enter", action: "done" });
    }
  });
  console.log("mock model server on 127.0.0.1:" + port);

    // 3. Launch the packaged app with remote debugging.
    let port1 = PORT_CDP;
    spawnApp(port1);

    try {
      // 4. Connect to the app renderer over CDP.
      const wsUrl = await waitForCdp(90_000, port1);
    let cdp = await connectCdp(wsUrl);
    console.log("connected to packaged app renderer");

    // 5. Save an API key through the UI (custom provider -> mock server).
    //    Wait until the renderer has loaded and the preload API is exposed.
    await waitForRenderer(cdp);

    await cdp.eval(`(async () => {
      const set = (id, v) => {
        const e = document.getElementById(id);
        e.value = v;
        e.dispatchEvent(new Event("input", { bubbles: true }));
        e.dispatchEvent(new Event("change", { bubbles: true }));
      };
      const prov = document.getElementById("provider");
      prov.value = "custom";
      prov.dispatchEvent(new Event("change", { bubbles: true }));
      set("baseurl", "http://127.0.0.1:${port}/v1");
      set("model", "e2e-model");
      set("apikey", ${JSON.stringify(TEST_KEY)});
      document.getElementById("save-key").click();
    })()`);
    // Poll for the save to land (IPC + keychain round-trip).
    let state = null;
    const saveDeadline = Date.now() + 15_000;
    while (Date.now() < saveDeadline) {
      state = await cdp.eval("window.ozerfly.getState()");
      if (state?.hasKey === true) break;
      await sleep(500);
    }
    if (!state?.hasKey) {
      const diag = await cdp.eval(`({
        log: document.getElementById("log").textContent,
        provider: document.getElementById("provider").value,
        baseurl: document.getElementById("baseurl").value,
        model: document.getElementById("model").value,
        apikeyLen: document.getElementById("apikey").value.length,
      })`);
      console.error("SAVE DIAG", JSON.stringify(diag));
    }
    assert(state?.hasKey === true, "API key was not saved (hasKey false) — keychain/safeStorage failed");
    assert(state?.config?.model === "e2e-model", `unexpected saved config: ${JSON.stringify(state?.config)}`);
    console.log("key saved through the UI; hasKey=true");

    // The key must be encrypted on disk, never plaintext.
    const configBase = process.env.XDG_CONFIG_HOME || path.join(process.env.HOME || "", ".config");
    const keysFile = path.join(configBase, "Ozerfly", "ozerfly.keys");
    assert(fs.existsSync(keysFile), `keychain file missing: ${keysFile}`);
    const keysRaw = fs.readFileSync(keysFile);
    assert(!keysRaw.toString("utf8", 0, Math.min(keysRaw.length, 4096)).includes(TEST_KEY), "API key stored in plaintext!");
    assert(keysRaw.length > 0, "keychain file is empty");
    console.log("key is encrypted on disk (" + keysRaw.length + " bytes)");

    // 5b. Restart the app (like an upgrade relaunch): provider and model must
    //     come back filled in, and changing the model must save without
    //     re-entering the stored API key. Use a fresh CDP port because the old
    //     process may still be releasing its debug port when we respawn.
    cdp.close();
    await stopApp();
    let port2 = port1 + 1;
    // Wait for the old debug port to be released (bounded), then pick a free port.
    const releaseDeadline = Date.now() + 10_000;
    while (Date.now() < releaseDeadline && (await portInUse(port1))) await sleep(200);
    while (await portInUse(port2)) port2 += 1;
    spawnApp(port2);
    const wsUrl2 = await waitForCdp(90_000, port2);
    const cdp2 = await connectCdp(wsUrl2);
    await waitForRenderer(cdp2);
    let restored = null;
    const restoreDeadline = Date.now() + 20_000;
    while (Date.now() < restoreDeadline) {
      restored = await cdp2.eval(`({
        provider: document.getElementById("provider").value,
        baseurl: document.getElementById("baseurl").value,
        model: document.getElementById("model").value,
        apikey: document.getElementById("apikey").value,
        state: null,
      })`);
      if (restored.provider === "custom" && restored.model === "e2e-model") break;
      await sleep(300);
    }
    assert(restored?.provider === "custom", `provider not restored after restart: ${JSON.stringify(restored)}`);
    assert(restored?.model === "e2e-model", `model not restored after restart: ${JSON.stringify(restored)}`);
    assert(restored?.baseurl === `http://127.0.0.1:${port}/v1`, `base URL not restored after restart: ${JSON.stringify(restored)}`);
    assert(restored?.apikey === "", "API key field should stay empty after restart");

    // Changing the model fires change -> auto-save with the stored key.
    await cdp2.eval(`(() => {
      const m = document.getElementById("model");
      m.value = "e2e-model-2";
      m.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    let changed = null;
    const changeDeadline = Date.now() + 15_000;
    while (Date.now() < changeDeadline) {
      changed = await cdp2.eval("window.ozerfly.getState()");
      if (changed?.config?.model === "e2e-model-2") break;
      await sleep(300);
    }
    assert(changed?.config?.model === "e2e-model-2", `model change was not saved: ${JSON.stringify(changed?.config)}`);
    assert(changed?.hasKey === true, "model change lost the stored key");

    // Explicit Save with an empty API key field also keeps the stored key.
    await cdp2.eval(`(() => {
      const m = document.getElementById("model");
      m.value = "e2e-model";
      const k = document.getElementById("apikey");
      k.value = "";
      document.getElementById("save-key").click();
    })()`);
    const backDeadline = Date.now() + 15_000;
    while (Date.now() < backDeadline) {
      state = await cdp2.eval("window.ozerfly.getState()");
      if (state?.config?.model === "e2e-model") break;
      await sleep(300);
    }
    assert(state?.config?.model === "e2e-model", `save without re-entering key failed: ${JSON.stringify(state?.config)}`);
    assert(state?.hasKey === true, "saving without re-entering key lost the stored key");
    console.log("restart restored provider/model; changes saved without re-entering the key");
    cdp = cdp2;

    // 6. Run a task.
    await cdp.eval(`(() => {
      document.getElementById("task").value = "type hello into the text field and press enter";
      document.getElementById("run").click();
    })()`);

    // 7. Click Approve whenever the approval dialog appears, until the task ends.
    const deadline = Date.now() + 120_000;
    let approvals = 0;
    let finished = false;
    let lastUi = null;
    while (Date.now() < deadline) {
      const ui = await cdp.eval(`({
        approvalVisible: !document.getElementById("approval").classList.contains("hidden"),
        running: document.getElementById("run").disabled,
        log: document.getElementById("log").textContent,
      })`);
      if (ui.approvalVisible) {
        await cdp.eval(`document.getElementById("approve").click()`);
        approvals += 1;
        console.log("approved action #" + approvals);
      }
      if (!ui.running && approvals > 0) {
        finished = true;
        if (/Done:/.test(ui.log)) break;
      }
      lastUi = ui;
      await sleep(150);
    }
    assert(finished, `task did not finish within 120s; last UI state: ${JSON.stringify(lastUi)}`);
    cdp.close();

    // 8. Assertions: the mock server was called with the saved key, and the
    //    text + Enter really arrived in the other window.
    assert(requests.length === 4, `expected 4 model requests, got ${requests.length}`);
    for (const r of requests) {
      assert(r.auth === `Bearer ${TEST_KEY}`, `model request used wrong auth: ${r.auth}`);
      assert(/chat\/completions$/.test(r.url || ""), `unexpected model URL: ${r.url}`);
    }
    assert(approvals === 1, `expected 1 approval (only the sensitive Enter), got ${approvals}`);

    const taValue = await targetWin.webContents.executeJavaScript("document.getElementById('ta').value");
    const keys = await targetWin.webContents.executeJavaScript("window.__keys || []");
    console.log("target textarea:", JSON.stringify(taValue), "keys:", JSON.stringify(keys));
    assert(taValue.includes("hello"), `typed text missing in target window (got ${JSON.stringify(taValue)})`);
    assert(keys.includes("Enter"), `Enter key missing in target window (got ${JSON.stringify(keys)})`);

    console.log("OZERFLY_E2E_OK", JSON.stringify({
      keySavedEncrypted: true,
      modelRequests: requests.length,
      approvals,
      typed: taValue.trim(),
      enterReceived: keys.includes("Enter"),
    }));
    cleanup(0);
  } catch (err) {
    fail(err.message, err.stack);
  }
});