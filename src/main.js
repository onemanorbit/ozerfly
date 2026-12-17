// Ozerfly main process.
import { app, BrowserWindow, ipcMain, desktopCapturer, screen, globalShortcut, shell, safeStorage } from "electron";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { runTask } from "./agent/loop.js";
import { createNutDriver, createFakeDriver } from "./agent/actions.js";
import { createFakeModel, SCRIPT_SUCCESS } from "./agent/fakeModel.js";
import { callModel, buildVisionMessages } from "./agent/model.js";
import { SYSTEM_PROMPT, normalizeAction } from "./agent/prompts.js";
import { detectSession } from "./agent/session.js";
import { createKeyStore, createSettingsStore, redactConfig } from "./agent/store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SMOKE = process.env.OZERFLY_SMOKE === "1" || process.argv.includes("--smoke");
const FAKE = process.env.OZERFLY_FAKE === "1" || SMOKE;
const STOP_ACCELERATOR = "CommandOrControl+Alt+S";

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

ipcMain.handle("ozerfly:clearKey", () => {
  keyStore.clear();
  return true;
});

ipcMain.handle("ozerfly:setConfirmEveryAction", (_e, value) => {
  settingsStore.save({ confirmEveryAction: Boolean(value) });
  return true;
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
  createWindow();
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
