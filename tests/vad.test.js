import { describe, it, expect } from "vitest";
import "../src/renderer/vad.js";

const { SilenceDetector } = globalThis.OzerflyVad;

const SAMPLE_RATE = 48000;
const BLOCK = 4096;

function tone(seconds, { amplitude = 0.5, frequency = 440, sampleRate = SAMPLE_RATE } = {}) {
  const out = new Float32Array(Math.round(seconds * sampleRate));
  for (let i = 0; i < out.length; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / sampleRate);
  }
  return out;
}

function silence(seconds, sampleRate = SAMPLE_RATE) {
  return new Float32Array(Math.round(seconds * sampleRate));
}

// Feed audio through the detector in the same block size the renderer uses and
// return the verdict that stopped it (or null).
function feed(detector, parts) {
  for (const part of parts) {
    for (let offset = 0; offset < part.length; offset += BLOCK) {
      const verdict = detector.push(part.subarray(offset, Math.min(part.length, offset + BLOCK)));
      if (verdict.stop) return verdict;
    }
  }
  return null;
}

describe("silence detection", () => {
  it("stops about 1.5 s after speech ends", () => {
    const detector = new SilenceDetector({ sampleRate: SAMPLE_RATE, silenceMs: 1500, maxMs: 30000 });
    const verdict = feed(detector, [tone(0.5), silence(3)]);
    expect(verdict).not.toBeNull();
    expect(verdict.reason).toBe("silence");
    expect(verdict.heardSpeech).toBe(true);
    // 0.5 s speech + ~1.5 s silence, with one 4096-sample block of tolerance.
    expect(verdict.elapsedMs).toBeGreaterThanOrEqual(1900);
    expect(verdict.elapsedMs).toBeLessThanOrEqual(2200);
  });

  it("stops after 1.5 s even when nothing was said", () => {
    const detector = new SilenceDetector({ sampleRate: SAMPLE_RATE, silenceMs: 1500, maxMs: 30000 });
    const verdict = feed(detector, [silence(3)]);
    expect(verdict.reason).toBe("silence");
    expect(verdict.heardSpeech).toBe(false);
    expect(verdict.elapsedMs).toBeGreaterThanOrEqual(1400);
    expect(verdict.elapsedMs).toBeLessThanOrEqual(1700);
  });

  it("does not stop while the user is still speaking", () => {
    const detector = new SilenceDetector({ sampleRate: SAMPLE_RATE, silenceMs: 1500, maxMs: 30000 });
    const verdict = feed(detector, [tone(3), silence(0.5)]);
    expect(verdict).toBeNull();
  });

  it("stops at 30 s even if speech never pauses", () => {
    const detector = new SilenceDetector({ sampleRate: SAMPLE_RATE, silenceMs: 1500, maxMs: 30000 });
    const verdict = feed(detector, [tone(31)]);
    expect(verdict.reason).toBe("max");
    expect(verdict.elapsedMs).toBeGreaterThanOrEqual(29900);
    expect(verdict.elapsedMs).toBeLessThanOrEqual(30100);
  });

  it("treats quiet background noise as silence", () => {
    const detector = new SilenceDetector({ sampleRate: SAMPLE_RATE, silenceMs: 1500, maxMs: 30000 });
    const quiet = tone(3, { amplitude: 0.002 });
    const verdict = feed(detector, [quiet]);
    expect(verdict.reason).toBe("silence");
    expect(verdict.heardSpeech).toBe(false);
  });

  it("honours a different sample rate", () => {
    const detector = new SilenceDetector({ sampleRate: 16000, silenceMs: 1500, maxMs: 30000 });
    const verdict = feed(detector, [silence(2, 16000)]);
    expect(verdict.reason).toBe("silence");
    expect(verdict.elapsedMs).toBeGreaterThanOrEqual(1400);
    expect(verdict.elapsedMs).toBeLessThanOrEqual(1700);
  });
});
