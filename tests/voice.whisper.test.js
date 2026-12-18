// Real Whisper transcription test. It needs a spoken WAV file and downloads
// the Whisper model, so it only runs when OZERFLY_WHISPER_WAV points at one.
// CI generates that file with espeak-ng (see .github/workflows/ci.yml).
import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import { configureWhisper, transcribeAudio, wavToInt16 } from "../src/agent/voice.js";

const WAV_PATH = process.env.OZERFLY_WHISPER_WAV;
const describeWithAudio = WAV_PATH ? describe : describe.skip;

describeWithAudio("local Whisper transcription", () => {
  beforeAll(() => {
    if (process.env.OZERFLY_MODEL_DIR) {
      configureWhisper({ cacheDir: process.env.OZERFLY_MODEL_DIR });
    }
  });

  it("transcribes spoken English from a WAV file", { timeout: 15 * 60 * 1000 }, async () => {
    const wav = fs.readFileSync(WAV_PATH);
    const { int16, sampleRate } = wavToInt16(wav);
    expect(int16.length).toBeGreaterThan(0);
    const text = await transcribeAudio(int16, sampleRate, { model: "tiny" });
    expect(text.length).toBeGreaterThan(0);
    // espeak-ng's synthetic voice is robotic, so accept either word of
    // "hello world" (it has been transcribed as "the low world.").
    expect(text.toLowerCase()).toMatch(/world|hello/);
  });
});
