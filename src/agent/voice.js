// Local voice transcription with Whisper, running entirely on this machine
// via @xenova/transformers. The model is downloaded from Hugging Face on
// first use and cached on disk, so it works offline afterwards. Audio never
// leaves the computer.

export const WHISPER_MODELS = {
  tiny: { id: "Xenova/whisper-tiny.en", lang: "en" },
  base: { id: "Xenova/whisper-base.en", lang: "en" },
};
export const DEFAULT_WHISPER_MODEL = "tiny";
export const WHISPER_SAMPLE_RATE = 16000;

let transformers = null;
let whisperPipe = null;
let whisperModelId = null;
let options = {};

// The main process calls this before the first transcription so the model is
// cached somewhere writable (the app's user data dir, not inside the asar).
export function configureWhisper(opts = {}) {
  options = { ...options, ...opts };
}

async function loadTransformers() {
  if (!transformers) {
    transformers = await import("@xenova/transformers");
    const { env } = transformers;
    env.allowLocalModels = false;
    env.useBrowserCache = false;
    if (options.cacheDir) env.cacheDir = options.cacheDir;
  }
  return transformers;
}

// Read a RIFF/WAVE file into 16-bit PCM samples and its sample rate.
export function wavToInt16(input) {
  let bytes;
  if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else if (ArrayBuffer.isView(input)) {
    bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  } else {
    throw new Error("audio must be an ArrayBuffer or a typed array");
  }
  if (bytes.length < 12) throw new Error("audio is too short to be a WAV file");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes[0] !== 0x52 || bytes[1] !== 0x49 || bytes[2] !== 0x46 || bytes[3] !== 0x46) {
    throw new Error("audio is not a RIFF/WAVE file");
  }
  let offset = 12;
  let sampleRate = WHISPER_SAMPLE_RATE;
  let dataStart = -1;
  let dataLength = 0;
  while (offset + 8 <= bytes.length) {
    const id = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    const size = view.getUint32(offset + 4, true);
    if (id === "fmt " && offset + 16 <= bytes.length) {
      sampleRate = view.getUint32(offset + 12, true);
    } else if (id === "data") {
      dataStart = offset + 8;
      dataLength = Math.min(size, bytes.length - dataStart);
      break;
    }
    offset += 8 + size + (size % 2);
  }
  if (dataStart < 0) throw new Error("WAV file has no data chunk");
  const pcm = new ArrayBuffer(dataLength - (dataLength % 2));
  new Uint8Array(pcm).set(bytes.subarray(dataStart, dataStart + pcm.byteLength));
  return { int16: new Int16Array(pcm), sampleRate };
}

// Whisper expects 16 kHz mono audio. Microphones usually record at 44.1 or
// 48 kHz, so resample (linear interpolation is enough for speech).
export function resampleTo16k(int16, samplingRate) {
  if (!samplingRate || samplingRate === WHISPER_SAMPLE_RATE) return int16;
  const ratio = WHISPER_SAMPLE_RATE / samplingRate;
  const length = Math.max(1, Math.floor(int16.length * ratio));
  const out = new Int16Array(length);
  for (let i = 0; i < length; i++) {
    const src = i / ratio;
    const i0 = Math.floor(src);
    const i1 = Math.min(int16.length - 1, i0 + 1);
    const frac = src - i0;
    out[i] = Math.round(int16[i0] * (1 - frac) + int16[i1] * frac);
  }
  return out;
}

// Transcribe raw PCM16 audio (Int16Array) at `samplingRate` Hz into text.
export async function transcribeAudio(int16, samplingRate, { model = DEFAULT_WHISPER_MODEL, onProgress } = {}) {
  const wanted = WHISPER_MODELS[model] || WHISPER_MODELS[DEFAULT_WHISPER_MODEL];
  if (!whisperPipe || whisperModelId !== wanted.id) {
    const { pipeline } = await loadTransformers();
    whisperPipe = null;
    whisperModelId = null;
    whisperPipe = await pipeline("automatic-speech-recognition", wanted.id, { progress_callback: onProgress });
    whisperModelId = wanted.id;
  }
  const pcm = resampleTo16k(int16, samplingRate);
  const float32 = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    float32[i] = pcm[i] / 32768;
  }
  const out = await whisperPipe(float32);
  return String(out?.text || "").trim();
}

export function isWhisperLoaded() {
  return whisperPipe !== null;
}

// ---------- Voice command parsing ----------

// Approve / decline words, only meaningful while an approval prompt is open.
const APPROVE_WORDS = new Set([
  "yes", "yeah", "yep", "yup", "approve", "approved", "ok", "okay", "sure", "go", "affirmative",
]);
const DECLINE_WORDS = new Set([
  "no", "nope", "decline", "cancel", "stop", "never", "abort", "reject", "negative",
]);

// Split a transcript into lower-case words without punctuation.
function transcriptWords(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[.!?,;:]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

// Parse a transcript into an action the loop understands, or null.
export function parseVoiceCommand(text) {
  const t = String(text || "").trim();
  const lower = t.toLowerCase();
  if (!lower) return { type: "unknown", raw: t };
  const words = transcriptWords(t);
  const first = words[0] || "";
  if (APPROVE_WORDS.has(first)) return { type: "approve", raw: t };
  if (DECLINE_WORDS.has(first)) return { type: "decline", raw: t };
  const m = /^(?:type|write|paste)\b\s+(.+)$/i.exec(t);
  if (m) return { type: "type", text: m[1].trim(), raw: t };
  const km = /^(?:press|hit|tap|key)\b\s+(.+)$/i.exec(t);
  if (km) return { type: "key", key: km[1].trim(), raw: t };
  if (/^(?:enter|return)\b/i.test(t)) return { type: "key", key: "enter", raw: t };
  return { type: "unknown", raw: t };
}

// Match free speech to an approval decision. Only to be consulted while an
// approval prompt is visible; speech at any other time is never an approval.
export function matchVoiceApproval(text) {
  const words = transcriptWords(text);
  if (!words.length) return null;
  if (APPROVE_WORDS.has(words[0])) return "approve";
  if (DECLINE_WORDS.has(words[0])) return "decline";
  const two = words.slice(0, 2).join(" ");
  if (two === "do it") return "approve";
  if (two === "do not" || two === "don't") return "decline";
  return null;
}
