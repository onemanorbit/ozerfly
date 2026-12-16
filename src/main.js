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
import { createKeyStore, redactConfig } from "./agent/store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SMOKE = process.env.OZERFLY_SMOKE === "1" || process.argv.includes("--smoke");
const FAKE = process.env.OZERFLY_FAKE === "1" || SMOKE;
const STOP_ACCELERATOR = "CommandOrControl+Alt+S";

app.setName("Ozerfly");

let win = null;
let running = false;
let stopRequested = false;
const keyStore = createKeyStore({
  safeStorage,
  fs,
  userDataPath: () => app.getPath("userData"),
});
const fakeDriver = createFakeDriver();
const fakeModel = createFakeModel(SCRIPT_SUCCESS, { normalize: normalizeAction });

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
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

function requestApproval(action, reason) {
  return new Promise((resolve) => {
    const id = ++approvalSeq;
    approvals.set(id, resolve);
    send("ozerfly:approval", { id, action, reason });
    setTimeout(() => {
      if (approvals.has(id)) {
        approvals.delete(id);
        resolve(false);
      }
    }, 120000);
  });
}

async function realModelDecide({ task, imageBase64, history }) {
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

ipcMain.handle("ozerfly:stopTask", () => {
  stopRequested = true;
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
  globalShortcut.register(STOP_ACCELERATOR, () => {
    stopRequested = true;
  });
  try {
    const driver = FAKE ? fakeDriver : createNutDriver({ desktopCapturer, screen });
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
    });
    return result;
  } catch (err) {
    send("ozerfly:log", { level: "error", message: `Unexpected error: ${err.message}` });
    return { status: "error", error: err.message };
  } finally {
    globalShortcut.unregister(STOP_ACCELERATOR);
    running = false;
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
