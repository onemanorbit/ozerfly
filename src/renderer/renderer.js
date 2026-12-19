const el = (id) => document.getElementById(id);
const PROVIDERS = {
  openai: { baseUrl: "https://api.openai.com/v1", hint: "e.g. gpt-4o-mini" },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", hint: "e.g. openai/gpt-4o-mini or google/gemini-3.5-flash" },
  groq: { baseUrl: "https://api.groq.com/openai/v1", hint: "e.g. qwen/qwen3.8-27b" },
  nvidia: { baseUrl: "https://integrate.api.nvidia.com/v1", hint: "e.g. nvidia/nemotron-3.5-super-vl-120b-a12b" },
  custom: { baseUrl: "", hint: "e.g. openai/gpt-4o-mini" },
};

let state = null;
let running = false;
let currentApprovalId = null;
let approvalVisible = false;

let voiceSettings = { voiceEnabled: true, voiceReviewFirst: false, voiceReplies: true, whisperModel: "tiny" };
let audioCtx = null;
let captureStream = null;
let captureSource = null;
let captureNode = null;
let captureSink = null;
let captureDetector = null;
let captureChunks = [];
let captureSampleRate = 48000;
let micUnavailable = false;
let captureStarting = false;

const VOICE_SILENCE_MS = 1500;
const VOICE_MAX_MS = 30000;

const synth = typeof window.speechSynthesis !== "undefined" ? window.speechSynthesis : null;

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
  el("running-hint").hidden = !value;
}

function stopKeyLabel() {
  const accel = state?.stopAccelerator || "CommandOrControl+Alt+S";
  const ctrl = state?.session?.type === "darwin" ? "Cmd" : "Ctrl";
  return accel.replace("CommandOrControl", ctrl);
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

// ---------- Voice ----------

function setVoiceStatus(text) {
  const badge = el("voice-status");
  if (!text) {
    badge.classList.add("hidden");
    badge.textContent = "";
    badge.className = "badge hidden";
    el("mic").classList.remove("recording");
    return;
  }
  badge.classList.remove("hidden");
  badge.textContent = text;
  badge.className = "badge warn";
  el("mic").classList.add("recording");
}

function speak(text) {
  if (!voiceSettings.voiceReplies || !synth) return;
  try {
    synth.cancel();
    synth.speak(new SpeechSynthesisUtterance(String(text)));
  } catch {
    // No speech engine on this system: stay silent.
  }
}

function int16ToBase64(int16) {
  const bytes = new Uint8Array(int16.buffer, int16.byteOffset, int16.byteLength);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function concatChunks(chunks) {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const out = new Int16Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function transcribePcm(int16, sampleRate) {
  return window.ozerfly.transcribeVoice(int16ToBase64(int16), sampleRate, voiceSettings.whisperModel);
}

function cleanupCapture() {
  try {
    captureNode?.disconnect();
    captureSource?.disconnect();
    captureSink?.disconnect();
  } catch {
    // Already disconnected.
  }
  try {
    captureStream?.getTracks().forEach((track) => track.stop());
  } catch {
    // The stream may already be closed.
  }
  captureNode = null;
  captureSource = null;
  captureSink = null;
  captureStream = null;
  captureDetector = null;
  captureChunks = [];
}

async function startCapture() {
  if (captureNode || captureStarting) return false;
  if (micUnavailable) return false;
  captureStarting = true;
  try {
    captureStream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
  } catch (err) {
    captureStarting = false;
    micUnavailable = true;
    log("error", `Microphone unavailable: ${err.message}`);
    speak("Microphone unavailable");
    return false;
  }
  captureStarting = false;
  try {
    if (!audioCtx) audioCtx = new AudioContext();
    if (audioCtx.state === "suspended") await audioCtx.resume().catch(() => {});
    captureSampleRate = audioCtx.sampleRate || 48000;
    captureSource = audioCtx.createMediaStreamSource(captureStream);
    captureNode = audioCtx.createScriptProcessor(4096, 1, 1);
    // A silent sink keeps the processor running without playing the mic back.
    captureSink = audioCtx.createGain();
    captureSink.gain.value = 0;
    captureChunks = [];
    captureDetector = new window.OzerflyVad.SilenceDetector({
      sampleRate: captureSampleRate,
      silenceMs: VOICE_SILENCE_MS,
      maxMs: VOICE_MAX_MS,
    });
    captureNode.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      const pcm = new Int16Array(input.length);
      for (let i = 0; i < input.length; i++) {
        const s = Math.max(-1, Math.min(1, input[i]));
        pcm[i] = Math.round(s < 0 ? s * 32768 : s * 32767);
      }
      captureChunks.push(pcm);
      const verdict = captureDetector?.push(input);
      if (verdict?.stop) {
        log("info", verdict.reason === "max"
          ? "Voice: 30 seconds reached — transcribing."
          : "Voice: silence detected — transcribing.");
        stopCapture(false);
      }
    };
    captureSource.connect(captureNode);
    captureNode.connect(captureSink);
    captureSink.connect(audioCtx.destination);
    setVoiceStatus("listening — speak, then pause");
    return true;
  } catch (err) {
    cleanupCapture();
    log("error", `Could not start the microphone: ${err.message}`);
    return false;
  }
}

function stopCapture(discard = false) {
  if (!captureNode) return;
  const chunks = captureChunks;
  cleanupCapture();
  setVoiceStatus("");
  if (!discard) transcribeDictation(chunks);
}

async function transcribeDictation(chunks) {
  if (!chunks.length) return;
  setVoiceStatus("transcribing");
  try {
    const pcm = concatChunks(chunks);
    if (!pcm.length) {
      setVoiceStatus("");
      return;
    }
    const result = await transcribePcm(pcm, captureSampleRate);
    setVoiceStatus("");
    if (!result?.ok) {
      log("error", `Voice: ${result?.error || "transcription failed"}`);
      speak("Voice transcription failed");
      return;
    }
    const text = String(result.text || "").trim();
    if (!text) {
      log("warn", "Voice: nothing understood.");
      speak("I did not catch that");
      return;
    }
    el("task").value = text;
    log("info", `Voice transcript: "${text}"`);
    if (voiceSettings.voiceReviewFirst) {
      log("info", "Voice transcript placed in the task box — press Run when you are happy with it.");
      speak("Transcript ready");
      return;
    }
    speak("Running");
    run();
  } catch (err) {
    setVoiceStatus("");
    log("error", `Voice: ${err.message}`);
  }
}

async function toggleVoice() {
  if (!voiceSettings.voiceEnabled) {
    log("warn", "Voice control is off — turn it on in the settings above.");
    return;
  }
  if (captureNode) {
    stopCapture(false);
    return;
  }
  micUnavailable = false;
  await startCapture();
}

async function saveVoiceSettings() {
  const next = {
    voiceEnabled: el("voice-enabled").checked,
    voiceReviewFirst: el("voice-review-first").checked,
    voiceReplies: el("voice-replies").checked,
    whisperModel: el("whisper-model").value,
  };
  voiceSettings = next;
  try {
    await window.ozerfly.setVoiceSettings(next);
  } catch (err) {
    log("error", `Could not save the voice settings: ${err.message}`);
  }
}

// ---------- First run / API key ----------

function showFirstRun(show) {
  el("first-run").classList.toggle("hidden", !show);
  if (show) el("first-run").scrollIntoView({ block: "nearest" });
}

function setFirstRunStatus(text, kind) {
  const status = el("fr-status");
  status.textContent = text;
  status.className = `hint ${kind || ""}`;
}

async function testKey() {
  const config = currentConfig();
  if (!config.baseUrl) return setFirstRunStatus("A base URL is required.", "bad");
  if (!config.model) return setFirstRunStatus("A model name is required.", "bad");
  if (!config.apiKey && !state?.hasKey) return setFirstRunStatus("An API key is required to test.", "bad");
  el("fr-test-key").disabled = true;
  setFirstRunStatus("Testing the key…");
  try {
    const result = await window.ozerfly.testKey(config);
    if (result?.result === "works") {
      setFirstRunStatus(`Key works — the model answered "${result.message}". Save it to continue.`, "ok");
      log("success", "API key works.");
    } else if (result?.result === "rejected") {
      setFirstRunStatus("The provider rejected this key. Check that it is correct and active.", "bad");
      log("error", "API key was rejected.");
    } else if (result?.result === "vision-unsupported") {
      setFirstRunStatus("The key works, but this model cannot read images. Pick a vision-capable model.", "warn");
      log("warn", "The model does not support images.");
    } else {
      setFirstRunStatus(`Could not test the key: ${result?.message || "unknown error"}`, "bad");
      log("error", `Could not test the key: ${result?.message || "unknown error"}`);
    }
  } catch (err) {
    setFirstRunStatus(`Could not test the key: ${err.message}`, "bad");
  } finally {
    el("fr-test-key").disabled = false;
  }
}

async function saveKey() {
  const config = currentConfig();
  if (!config.baseUrl) return log("error", "Base URL is required.");
  if (!config.model) return log("error", "Model name is required.");
  if (!config.apiKey && !state?.hasKey) return log("error", "API key is required to save.");
  try {
    await window.ozerfly.saveKey(config);
    el("apikey").value = "";
    log("success", "Settings saved. Key encrypted in your OS keychain.");
    showFirstRun(false);
    state = await window.ozerfly.getState();
    if (state?.hasKey) {
      el("key-hint").textContent = "A key is saved in your OS keychain. Type a new one to replace it.";
    }
  } catch (err) {
    log("error", `Could not save key: ${err.message}`);
  }
}

// Changing provider or model saves automatically when a key is already
// stored, without asking for the key again.
async function autoSaveConfig() {
  if (!state?.hasKey) return;
  const config = { ...currentConfig(), apiKey: "" };
  if (!config.baseUrl || !config.model) return;
  try {
    await window.ozerfly.saveKey(config);
    state = await window.ozerfly.getState();
    log("success", "Settings saved.");
  } catch (err) {
    log("error", `Could not save settings: ${err.message}`);
  }
}

// ---------- Wiring ----------

async function init() {
  state = await window.ozerfly.getState();
  setSessionBadge(state.session);
  el("mode-badge").classList.toggle("hidden", !state.fakeMode);
  el("confirm-all").checked = state.confirmEveryAction === true;
  el("running-hint").textContent = `Task running — press ${stopKeyLabel()} to stop.`;
  el("hotkey-hint").textContent = `Global stop hotkey: ${stopKeyLabel()} · Voice: Ctrl+Alt+V`;
  voiceSettings = (await window.ozerfly.getVoiceSettings()) || voiceSettings;
  el("voice-enabled").checked = voiceSettings.voiceEnabled;
  el("voice-review-first").checked = voiceSettings.voiceReviewFirst;
  el("voice-replies").checked = voiceSettings.voiceReplies;
  el("whisper-model").value = voiceSettings.whisperModel;
  if (state.config) {
    const provider = PROVIDERS[state.config.provider] ? state.config.provider : "custom";
    el("provider").value = provider;
    applyProviderPreset(provider, state.config.baseUrl);
    el("model").value = state.config.model || "";
    if (state.config.hasKey) {
      el("key-hint").textContent = "A key is saved in your OS keychain. Type a new one to replace it.";
    }
  } else {
    el("provider").value = "openai";
    applyProviderPreset("openai");
  }
  showFirstRun(!state.hasKey);
  if (!state.hasKey) {
    setFirstRunStatus("Save your API key first — Ozerfly cannot run a task without one.");
  }
  log("info", "Ozerfly ready. Type a task and press Enter.");
}

el("provider").addEventListener("change", async () => {
  applyProviderPreset(el("provider").value, "");
  await autoSaveConfig();
});
el("model").addEventListener("change", autoSaveConfig);

el("confirm-all").addEventListener("change", async () => {
  const enabled = el("confirm-all").checked;
  try {
    await window.ozerfly.setConfirmEveryAction(enabled);
    log("info", enabled
      ? "Approval: Ozerfly will ask before every click, key press and typing."
      : "Approval: per-action prompts off. Sensitive actions (send, delete, pay, submit, install, commands) still ask.");
  } catch (err) {
    el("confirm-all").checked = !enabled;
    log("error", `Could not save the approval setting: ${err.message}`);
  }
});

el("voice-enabled").addEventListener("change", saveVoiceSettings);
el("voice-review-first").addEventListener("change", saveVoiceSettings);
el("voice-replies").addEventListener("change", saveVoiceSettings);
el("whisper-model").addEventListener("change", saveVoiceSettings);

el("fr-preset").addEventListener("change", () => {
  const value = el("fr-preset").value;
  if (!value) return;
  const [provider, model] = value.split("|");
  el("provider").value = provider;
  applyProviderPreset(provider, "");
  el("model").value = model;
  setFirstRunStatus(`Model set to "${model}". Paste your API key above, then test it.`);
});

el("fr-test-key").addEventListener("click", testKey);
el("fr-save-key").addEventListener("click", saveKey);
el("save-key").addEventListener("click", saveKey);

el("clear-key").addEventListener("click", async () => {
  await window.ozerfly.clearKey();
  state = await window.ozerfly.getState();
  el("key-hint").textContent = "Keys are encrypted with your OS keychain and never sent anywhere except your chosen model.";
  log("info", "Saved settings removed.");
  showFirstRun(true);
  setFirstRunStatus("Key removed. Paste a new key above, test it and save it.");
});

async function run() {
  if (running) return;
  const task = el("task").value.trim();
  if (!task) return log("warn", "Type a task first.");
  if (captureNode) stopCapture(true);
  if (!state?.hasKey) {
    log("error", "Save your API key first — fill in the provider, model and key above.");
    showFirstRun(true);
    el("apikey").focus();
    return;
  }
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
el("mic").addEventListener("click", toggleVoice);

window.ozerfly.onLog((entry) => log(entry.level || "info", entry.message));

window.ozerfly.onVoiceProgress((info) => {
  if (typeof info?.progress === "number") {
    setVoiceStatus(`downloading model ${Math.round(info.progress)}%`);
  }
});

window.ozerfly.onVoiceToggle(() => toggleVoice());

window.ozerfly.onApproval(({ id, action, reason }) => {
  currentApprovalId = id;
  approvalVisible = true;
  el("approval-reason").textContent = reason;
  el("approval-action").textContent = JSON.stringify(action, null, 2);
  el("approval").classList.remove("hidden");
  speak("Approval needed");
});

function approveCurrent() {
  if (currentApprovalId == null) return;
  const id = currentApprovalId;
  currentApprovalId = null;
  approvalVisible = false;
  el("approval").classList.add("hidden");
  window.ozerfly.approvalResponse({ id, approved: true });
}

function declineCurrent() {
  if (currentApprovalId == null) return;
  const id = currentApprovalId;
  currentApprovalId = null;
  approvalVisible = false;
  el("approval").classList.add("hidden");
  window.ozerfly.approvalResponse({ id, approved: false });
}

el("approve").addEventListener("click", approveCurrent);
el("decline").addEventListener("click", declineCurrent);

init();
