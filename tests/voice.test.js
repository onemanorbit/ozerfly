import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_WHISPER_MODEL,
  WHISPER_MODELS,
  resampleTo16k,
  wavToInt16,
} from "../src/agent/voice.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

function makeWav({ sampleRate = 16000, samples = 100 } = {}) {
  const dataBytes = samples * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < samples; i++) buffer.writeInt16LE(i * 100, 44 + i * 2);
  return buffer;
}

describe("wavToInt16", () => {
  it("reads the samples and the sample rate of a WAV file", () => {
    const wav = makeWav({ sampleRate: 48000, samples: 8 });
    const { int16, sampleRate } = wavToInt16(wav);
    expect(sampleRate).toBe(48000);
    expect(int16.length).toBe(8);
    expect(int16[3]).toBe(300);
  });

  it("accepts an ArrayBuffer", () => {
    const wav = makeWav({ samples: 4 });
    const arrayBuffer = wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength);
    const { int16 } = wavToInt16(arrayBuffer);
    expect(int16.length).toBe(4);
  });

  it("rejects data that is not a RIFF/WAVE file", () => {
    expect(() => wavToInt16(Buffer.from("not a wav file at all"))).toThrow(/RIFF/);
  });

  it("rejects a WAV file without a data chunk", () => {
    const header = Buffer.alloc(36);
    header.write("RIFF", 0, "ascii");
    header.writeUInt32LE(28, 4);
    header.write("WAVE", 8, "ascii");
    header.write("fmt ", 12, "ascii");
    header.writeUInt32LE(16, 16);
    expect(() => wavToInt16(header)).toThrow(/data chunk/);
  });
});

describe("resampleTo16k", () => {
  it("keeps 16 kHz audio untouched", () => {
    const input = new Int16Array([1, 2, 3]);
    expect(resampleTo16k(input, 16000)).toBe(input);
  });

  it("halves 32 kHz audio", () => {
    const input = new Int16Array(100);
    const out = resampleTo16k(input, 32000);
    expect(out.length).toBe(50);
  });

  it("keeps 48 kHz audio above 16 kHz length", () => {
    const input = new Int16Array(480);
    const out = resampleTo16k(input, 48000);
    expect(out.length).toBe(160);
  });
});

describe("no voice approvals anywhere", () => {
  it("voice.js no longer exports approval matching or voice commands", async () => {
    const mod = await import("../src/agent/voice.js");
    expect(mod.matchVoiceApproval).toBeUndefined();
    expect(mod.parseVoiceCommand).toBeUndefined();
  });

  it("no source file listens for spoken yes/no approvals", () => {
    const files = [
      "src/agent/voice.js",
      "src/main.js",
      "src/preload.cjs",
      "src/renderer/renderer.js",
      "src/renderer/index.html",
    ];
    for (const file of files) {
      const text = fs.readFileSync(path.join(ROOT, file), "utf8");
      expect(text, file).not.toMatch(/matchVoiceApproval|parseVoiceCommand|listening for yes\/no|Voice approval/i);
    }
  });

  it("the transcribe handler returns text only, no approval decision", () => {
    const main = fs.readFileSync(path.join(ROOT, "src/main.js"), "utf8");
    const start = main.indexOf('ipcMain.handle("ozerfly:transcribe"');
    const end = main.indexOf('ipcMain.handle("ozerfly:stopTask"');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const block = main.slice(start, end);
    expect(block).toContain("return { ok: true, text }");
    expect(block).not.toMatch(/approval/i);
  });
});

describe("whisper model presets", () => {
  it("defaults to the tiny English model", () => {
    expect(DEFAULT_WHISPER_MODEL).toBe("tiny");
    expect(WHISPER_MODELS.tiny.id).toBe("Xenova/whisper-tiny.en");
    expect(WHISPER_MODELS.base.id).toBe("Xenova/whisper-base.en");
  });
});
