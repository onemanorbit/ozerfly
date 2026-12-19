// Silence detection for push-to-talk. Loaded by the renderer as a plain
// script (sets window.OzerflyVad) and by unit tests (sets globalThis.OzerflyVad),
// so the same code decides when a recording ends in the app and in tests.
(function (root) {
  class SilenceDetector {
    constructor({ sampleRate = 48000, silenceMs = 1500, maxMs = 30000, threshold = 0.01 } = {}) {
      this.sampleRate = sampleRate;
      this.silenceSamples = Math.round((silenceMs / 1000) * sampleRate);
      this.maxSamples = Math.round((maxMs / 1000) * sampleRate);
      this.threshold = threshold;
      this.total = 0;
      this.lastSpeechAt = -1;
      this.heardSpeech = false;
    }

    // Push one block of mono Float32 samples (-1..1). Returns
    // { stop, reason: "silence"|"max"|null, elapsedMs, heardSpeech }.
    push(samples) {
      let sum = 0;
      for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
      const rms = samples.length ? Math.sqrt(sum / samples.length) : 0;
      this.total += samples.length;
      if (rms >= this.threshold) {
        this.lastSpeechAt = this.total;
        this.heardSpeech = true;
      }
      const result = (stop, reason) => ({
        stop,
        reason,
        elapsedMs: Math.round((this.total / this.sampleRate) * 1000),
        heardSpeech: this.heardSpeech,
      });
      if (this.total >= this.maxSamples) return result(true, "max");
      const lastSound = this.lastSpeechAt >= 0 ? this.lastSpeechAt : 0;
      if (this.total - lastSound >= this.silenceSamples) return result(true, "silence");
      return result(false, null);
    }
  }

  const api = { SilenceDetector };
  root.OzerflyVad = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
