const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("ozerfly", {
  getState: () => ipcRenderer.invoke("ozerfly:getState"),
  saveKey: (config) => ipcRenderer.invoke("ozerfly:saveKey", config),
  clearKey: () => ipcRenderer.invoke("ozerfly:clearKey"),
  setConfirmEveryAction: (value) => ipcRenderer.invoke("ozerfly:setConfirmEveryAction", value),
  setVoiceSettings: (value) => ipcRenderer.invoke("ozerfly:setVoiceSettings", value),
  runTask: (task) => ipcRenderer.invoke("ozerfly:runTask", task),
  stopTask: () => ipcRenderer.invoke("ozerfly:stopTask"),
  approvalResponse: (payload) => ipcRenderer.invoke("ozerfly:approvalResponse", payload),
  onLog: (cb) => ipcRenderer.on("ozerfly:log", (_e, entry) => cb(entry)),
  onApproval: (cb) => ipcRenderer.on("ozerfly:approval", (_e, payload) => cb(payload)),
  onVoiceToggle: (cb) => ipcRenderer.on("ozerfly:voice-toggle", (_e) => cb()),
  transcribeVoice: (wavBase64, model) => ipcRenderer.invoke("ozerfly:transcribe", { wav: wavBase64, model }),
  onVoiceProgress: (cb) => ipcRenderer.on("ozerfly:voice-progress", (_e, payload) => cb(payload)),
  testKey: (config) => ipcRenderer.invoke("ozerfly:testKey", config),
});
