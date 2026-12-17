const el = (id) => document.getElementById(id);
const PROVIDERS = {
  openai: { baseUrl: "https://api.openai.com/v1", hint: "e.g. gpt-4o-mini" },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", hint: "e.g. openai/gpt-4o-mini" },
  groq: { baseUrl: "https://api.groq.com/openai/v1", hint: "e.g. llama-3.2-90b-vision-preview" },
  nvidia: { baseUrl: "https://integrate.api.nvidia.com/v1", hint: "e.g. meta/llama-3.2-90b-vision-instruct" },
  custom: { baseUrl: "", hint: "full base URL ending in /v1" },
};

let state = null;
let running = false;
let currentApprovalId = null;

function log(level, message) {
  const entry = document.createElement("div");
  entry.className = `entry ${level}`;
  entry.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
  el("log").appendChild(entry);
  el("log").scrollTop = el("log").scrollHeight;
}

function setRunning(value) {
  running = value;
  el("run").disabled = value;
  el("stop").disabled = !value;
}

function setSessionBadge(session) {
  const badge = el("session-badge");
  if (session.type === "x11" && session.supported) {
    badge.textContent = "X11";
    badge.className = "badge ok";
  } else if (session.type === "wayland") {
    badge.textContent = "Wayland (unsupported yet)";
    badge.className = "badge bad";
    badge.title = session.message;
  } else if (["win32", "darwin"].includes(session.type)) {
    badge.textContent = session.type === "win32" ? "Windows" : "macOS (experimental)";
    badge.className = "badge warn";
  } else {
    badge.textContent = "display: unknown";
    badge.className = "badge warn";
    badge.title = session.message;
  }
}

function applyProviderPreset(name, baseUrl) {
  const preset = PROVIDERS[name] || PROVIDERS.custom;
  el("custom-url-row").hidden = name !== "custom";
  el("model").placeholder = preset.hint;
  if (name !== "custom") el("baseurl").value = preset.baseUrl;
  else el("baseurl").value = baseUrl || "";
}

function currentConfig() {
  const provider = el("provider").value;
  return {
    provider,
    baseUrl: (provider === "custom" ? el("baseurl").value : PROVIDERS[provider].baseUrl).trim(),
    model: el("model").value.trim(),
    apiKey: el("apikey").value,
  };
}

async function init() {
  state = await window.ozerfly.getState();
  setSessionBadge(state.session);
  el("mode-badge").classList.toggle("hidden", !state.fakeMode);
  el("confirm-all").checked = state.confirmEveryAction !== false;
  el("hotkey-hint").textContent = `Global stop hotkey: ${state.stopAccelerator.replace("CommandOrControl", state.session.type === "darwin" ? "Cmd" : "Ctrl")}`;
  if (state.config) {
    applyProviderPreset(state.config.provider, state.config.baseUrl);
    el("model").value = state.config.model || "";
    el("key-hint").textContent = state.config.hasKey
      ? "A key is saved in your OS keychain. Type a new one to replace it."
      : el("key-hint").textContent;
  } else {
    applyProviderPreset("openai");
  }
  log("info", "Ozerfly ready. Type a task and press Enter.");
}

el("provider").addEventListener("change", () => applyProviderPreset(el("provider").value, ""));

el("confirm-all").addEventListener("change", async () => {
  const enabled = el("confirm-all").checked;
  try {
    await window.ozerfly.setConfirmEveryAction(enabled);
    log("info", enabled
      ? "Approval: Ozerfly will ask before every click, key press and typing."
      : "Approval: per-action prompts off. Risky typing still asks.");
  } catch (err) {
    el("confirm-all").checked = !enabled;
    log("error", `Could not save the approval setting: ${err.message}`);
  }
});

el("save-key").addEventListener("click", async () => {
  const config = currentConfig();
  if (!config.baseUrl) return log("error", "Base URL is required.");
  if (!config.model) return log("error", "Model name is required.");
  if (!config.apiKey) return log("error", "API key is required to save.");
  try {
    await window.ozerfly.saveKey(config);
    el("apikey").value = "";
    log("success", "Settings saved. Key encrypted in your OS keychain.");
  } catch (err) {
    log("error", `Could not save key: ${err.message}`);
  }
});

el("clear-key").addEventListener("click", async () => {
  await window.ozerfly.clearKey();
  log("info", "Saved settings removed.");
});

async function run() {
  if (running) return;
  const task = el("task").value.trim();
  if (!task) return log("warn", "Type a task first.");
  setRunning(true);
  try {
    const result = await window.ozerfly.runTask(task);
    if (result?.status === "error") log("error", result.error || "task failed");
  } catch (err) {
    log("error", err.message);
  } finally {
    setRunning(false);
  }
}

el("run").addEventListener("click", run);
el("task").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    run();
  }
});

el("stop").addEventListener("click", () => window.ozerfly.stopTask());

window.ozerfly.onLog((entry) => log(entry.level || "info", entry.message));

window.ozerfly.onApproval(({ id, action, reason }) => {
  currentApprovalId = id;
  el("approval-reason").textContent = reason;
  el("approval-action").textContent = JSON.stringify(action, null, 2);
  el("approval").classList.remove("hidden");
});

el("approve").addEventListener("click", async () => {
  if (currentApprovalId == null) return;
  el("approval").classList.add("hidden");
  await window.ozerfly.approvalResponse({ id: currentApprovalId, approved: true });
  currentApprovalId = null;
});

el("decline").addEventListener("click", async () => {
  if (currentApprovalId == null) return;
  el("approval").classList.add("hidden");
  await window.ozerfly.approvalResponse({ id: currentApprovalId, approved: false });
  currentApprovalId = null;
});

init();
