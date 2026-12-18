// Ozerfly main process.
import { app, BrowserWindow, ipcMain, desktopCapturer, screen, globalShortcut, shell, safeStorage, session } from "electron";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { runTask } from "./agent/loop.js";
import { createNutDriver, createFakeDriver } from "./agent/actions.js";
import { createFakeModel, SCRIPT_SUCCESS } from "./agent/fakeModel.js";
import { callModel, buildVisionMessages, joinUrl } from "./agent/model.js";
import { SYSTEM_PROMPT, normalizeAction } from "./agent/prompts.js";
import { detectSession } from "./agent/session.js";
import { createKeyStore, createSettingsStore, redactConfig } from "./agent/store.js";
import { configureWhisper, matchVoiceApproval, transcribeAudio, DEFAULT_WHISPER_MODEL } from "./agent/voice.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SMOKE = process.env.OZERFLY_SMOKE === "1" || process.argv.includes("--smoke");
const FAKE = process.env.OZERFLY_FAKE === "1" || SMOKE;
const STOP_ACCELERATOR = "CommandOrControl+Alt+S";
const VOICE_ACCELERATOR = "CommandOrControl+Alt+V";

app.setName("Ozerfly");

let win = null;
let running = false;
let stopRequested = false;
let taskAbort = null;
const keyStore = createKeyStore({
  safeStorage,
  fs,
  userDataPath: () => app.getPath("userData"),
});
const settingsStore = createSettingsStore({
  fs,
  userDataPath: () => app.getPath("userData"),
});
const fakeDriver = createFakeDriver();
const fakeModel = createFakeModel(SCRIPT_SUCCESS, { normalize: normalizeAction });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function confirmEveryAction() {
  return settingsStore.load().confirmEveryAction !== false;
}

function showWindow() {
  if (win && !win.isDestroyed()) {
    win.show();
    win.focus();
  }
}

// Hide Ozerfly (and let the compositor redraw) before capturing or acting, so
// clicks and keys never land on Ozerfly's own window.
async function hideWindow() {
  if (win && !win.isDestroyed()) {
    if (win.isVisible()) win.hide();
    await sleep(150);
  }
}

function createHidingDriver(driver) {
  return {
    async screenshot() {
      await hideWindow();
      return driver.screenshot();
    },
    async execute(action) {
      await hideWindow();
      return driver.execute(action);
    },
    async getScreenSize() {
      return driver.getScreenSize();
    },
  };
}

function createWindow() {
  win = new BrowserWindow({
    width: 460,
    height: 720,
    minWidth: 380,
    title: "Ozerfly",
    backgroundColor: "#0f1115",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, "renderer", "index.html"));
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
}

// pending approvals: id -> resolve
const approvals = new Map();
let approvalSeq = 0;

function requestApproval(action, reason, signal = null) {
  return new Promise((resolve) => {
    const id = ++approvalSeq;
    approvals.set(id, resolve);
    // The window is hidden while a task runs; show it so the user can answer.
    showWindow();
    send("ozerfly:approval", { id, action, reason });
    const timeout = setTimeout(() => {
      if (approvals.has(id)) {
        approvals.delete(id);
        resolve(false);
      }
    }, 120000);
    // If the user presses Stop while an approval is pending, answer "no"
    // immediately instead of leaving the loop waiting.
    if (signal) {
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(timeout);
          if (approvals.has(id)) {
            approvals.delete(id);
            resolve(false);
          }
        },
        { once: true },
      );
    }
  });
}

function requestStop() {
  stopRequested = true;
  if (taskAbort) taskAbort.abort();
}

async function realModelDecide({ task, imageBase64, history, signal }) {
  const config = keyStore.load();
  const messages = buildVisionMessages({
    systemPrompt: SYSTEM_PROMPT,
    task,
    imageBase64,
    history,
  });
  const raw = await callModel({
    baseUrl: config?.baseUrl,
    apiKey: config?.apiKey,
    model: config?.model,
    messages,
    signal,
  });
  return raw;
}

ipcMain.handle("ozerfly:getState", () => {
  const session = process.platform === "linux" ? detectSession(process.env) : { type: process.platform, supported: true, message: "" };
  let hasKey = false;
  try {
    hasKey = Boolean(keyStore.load()?.apiKey);
  } catch {
    hasKey = false;
  }
  return {
    version: app.getVersion(),
    fakeMode: FAKE,
    session,
    hasKey,
    confirmEveryAction: confirmEveryAction(),
    config: (() => {
      try {
        const c = keyStore.load();
        return c ? { provider: c.provider, baseUrl: c.baseUrl, model: c.model, hasKey: Boolean(c.apiKey) } : null;
      } catch {
        return null;
      }
    })(),
    stopAccelerator: STOP_ACCELERATOR,
  };
});

ipcMain.handle("ozerfly:saveKey", (_e, config) => {
  // Never log the API key.
  keyStore.save({ provider: config.provider, baseUrl: config.baseUrl, model: config.model, apiKey: config.apiKey });
  return true;
});

const TINY_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

ipcMain.handle("ozerfly:testKey", async (_e, config) => {
  if (!config?.baseUrl || !config?.apiKey || !config?.model) {
    return { ok: false, result: "error", message: "Provider, base URL, model and API key are required." };
  }
  try {
    const res = await fetch(joinUrl(config.baseUrl, "chat/completions"), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "Reply with exactly the word: ok" },
              { type: "image_url", image_url: { url: `data:image/png;base64,${TINY_PNG}` } },
            ],
          },
        ],
        max_tokens: 5,
        temperature: 0,
      }),
    });
    const body = await res.text();
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        return { ok: true, result: "rejected" };
      }
      if (/image|vision|multimodal|content part|image_url/i.test(body) && (res.status === 400 || res.status === 404 || res.status === 422)) {
        return { ok: true, result: "vision-unsupported" };
      }
      return { ok: true, result: "error", message: `API error ${res.status}: ${body.slice(0, 200)}` };
    }
    let data;
    try {
      data = JSON.parse(body);
    } catch {
      return { ok: true, result: "error", message: "model API returned non-JSON body" };
    }
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      return { ok: true, result: "error", message: "model returned empty content" };
    }
    return { ok: true, result: "works", message: content.trim() };
  } catch (err) {
    return { ok: false, result: "error", message: `could not reach the model: ${err.message}` };
  }
});

ipcMain.handle("ozerfly:clearKey", () => {
  keyStore.clear();
  return true;
});

ipcMain.handle("ozerfly:setConfirmEveryAction", (_e, value) => {
  settingsStore.save({ confirmEveryAction: Boolean(value) });
  return true;
});

ipcMain.handle("ozerfly:getVoiceSettings", () => {
  const s = settingsStore.load();
  return {
    voiceEnabled: s.voiceEnabled !== false,
    voiceReviewFirst: s.voiceReviewFirst === true,
    voiceReplies: s.voiceReplies !== false,
    whisperModel: s.whisperModel || DEFAULT_WHISPER_MODEL,
  };
});

ipcMain.handle("ozerfly:setVoiceSettings", (_e, value) => {
  const s = settingsStore.load();
  settingsStore.save({
    ...s,
    voiceEnabled: value.voiceEnabled !== false,
    voiceReviewFirst: Boolean(value.voiceReviewFirst),
    voiceReplies: value.voiceReplies !== false,
    whisperModel: value.whisperModel || DEFAULT_WHISPER_MODEL,
  });
  return true;
});

// Transcribe recorded 16-bit PCM (base64) locally with Whisper. The audio never
// leaves the machine; only the resulting text is returned to the renderer.
ipcMain.handle("ozerfly:transcribe", async (_e, payload) => {
  const pcm = payload?.pcm;
  if (!pcm) return { ok: false, error: "no audio was recorded" };
  try {
    const buf = Buffer.from(pcm, "base64");
    const sampleCount = Math.floor(buf.byteLength / 2);
    if (!sampleCount) return { ok: false, error: "the recording was empty" };
    const int16 = new Int16Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) int16[i] = buf.readInt16LE(i * 2);
    const sampleRate = Number(payload?.sampleRate) || 48000;
    const text = await transcribeAudio(int16, sampleRate, {
      model: payload?.model || DEFAULT_WHISPER_MODEL,
      onProgress: (info) => {
        const progress = typeof info?.progress === "number" ? info.progress : null;
        send("ozerfly:voice-progress", { progress, file: info?.file || null });
      },
    });
    return { ok: true, text, approval: matchVoiceApproval(text) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle("ozerfly:stopTask", () => {
  requestStop();
  return true;
});

ipcMain.handle("ozerfly:approvalResponse", (_e, { id, approved }) => {
  const resolve = approvals.get(id);
  if (resolve) {
    approvals.delete(id);
    resolve(Boolean(approved));
  }
  return true;
});

ipcMain.handle("ozerfly:runTask", async (_e, task) => {
  if (running) return { status: "error", error: "a task is already running" };
  if (process.platform === "linux") {
    const session = detectSession(process.env);
    if (!session.supported && session.type === "wayland") {
      send("ozerfly:log", { level: "error", message: session.message });
      return { status: "error", error: session.message };
    }
  }
  running = true;
  stopRequested = false;
  taskAbort = new AbortController();
  globalShortcut.register(STOP_ACCELERATOR, requestStop);
  try {
    const driver = FAKE
      ? fakeDriver
      : createHidingDriver(createNutDriver({ desktopCapturer, screen }));
    const model = FAKE
      ? fakeModel
      : {
          decide: realModelDecide,
          normalize: normalizeAction,
        };
    const result = await runTask({
      model,
      driver,
      task: String(task || ""),
      systemPrompt: SYSTEM_PROMPT,
      logger: (entry) => send("ozerfly:log", entry),
      shouldStop: () => stopRequested,
      approval: requestApproval,
      confirmAll: confirmEveryAction(),
      signal: taskAbort.signal,
    });
    return result;
  } catch (err) {
    send("ozerfly:log", { level: "error", message: `Unexpected error: ${err.message}` });
    return { status: "error", error: err.message };
  } finally {
    globalShortcut.unregister(STOP_ACCELERATOR);
    showWindow();
    running = false;
    taskAbort = null;
  }
});

app.whenReady().then(() => {
  // The Whisper model is downloaded once and cached in the user data dir, so
  // voice control keeps working offline afterwards.
  configureWhisper({
    cacheDir: process.env.OZERFLY_MODEL_DIR || path.join(app.getPath("userData"), "whisper-models"),
  });
  // The microphone is only used while the user holds the mic button or the
  // voice hotkey; allow the media request from our own window.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === "media" || permission === "audioCapture");
  });
  session.defaultSession.setPermissionCheckHandler(() => true);
  createWindow();
  globalShortcut.register(VOICE_ACCELERATOR, () => send("ozerfly:voice-toggle"));
  if (SMOKE) {
    setTimeout(async () => {
      const ok = win && !win.isDestroyed() && win.webContents;
      console.log("OZERFLY_SMOKE_OK", ok ? "window-loaded" : "window-failed");
      app.exit(ok ? 0 : 1);
    }, 4000);
  }
});

app.on("window-all-closed", () => {
  app.quit();
});
