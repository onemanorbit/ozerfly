import { describe, it, expect, vi } from "vitest";
import { createKeyStore, createSettingsStore, redactConfig } from "../src/agent/store.js";

function makeDeps() {
  const files = new Map();
  // Mirrors the real Electron safeStorage contract: encryptString takes a
  // string and throws on anything else; decryptString takes a Buffer and
  // returns a string.
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (text) => {
      if (typeof text !== "string") {
        throw new TypeError(
          "Failed to execute 'encryptString' on 'SafeStorage': parameter 1 is not of type 'String'.",
        );
      }
      const payload = Buffer.from(text, "utf8").toString("base64");
      return Buffer.concat([Buffer.from("enc:"), Buffer.from(payload, "utf8")]);
    },
    decryptString: (buf) => {
      if (!Buffer.isBuffer(buf)) {
        throw new TypeError(
          "Failed to execute 'decryptString' on 'SafeStorage': parameter 1 is not of type 'Buffer'.",
        );
      }
      return Buffer.from(buf.subarray(4).toString("utf8"), "base64").toString("utf8");
    },
  };
  const fs = {
    readFileSync: (p) => {
      if (!files.has(p)) throw new Error("not found");
      return files.get(p);
    },
    writeFileSync: (p, data) => files.set(p, data),
    mkdirSync: vi.fn(),
  };
  return { files, safeStorage, fs, userDataPath: () => "/userdata" };
}

describe("key store", () => {
  it("saves and loads config through encryption", () => {
    const d = makeDeps();
    const store = createKeyStore(d);
    store.save({ provider: "openai", baseUrl: "https://x/v1", model: "m", apiKey: "sk-secret" });
    const loaded = store.load();
    expect(loaded.apiKey).toBe("sk-secret");
    // on-disk content must be encrypted, never plaintext
    const onDisk = [...d.files.values()][0].toString("utf8");
    expect(onDisk.startsWith("enc:")).toBe(true);
    expect(onDisk).not.toContain("sk-secret");
  });

  it("clear removes the key but keeps the store usable", () => {
    const d = makeDeps();
    const store = createKeyStore(d);
    store.save({ apiKey: "sk-1" });
    store.clear();
    expect(store.load()).toBeNull();
  });

  it("refuses to store when OS encryption is unavailable", () => {
    const d = makeDeps();
    d.safeStorage.isEncryptionAvailable = () => false;
    const store = createKeyStore(d);
    expect(() => store.save({ apiKey: "sk-1" })).toThrow(/not available/);
    expect(d.files.size).toBe(0);
  });

  it("tolerates a missing file on load", () => {
    const d = makeDeps();
    const store = createKeyStore(d);
    expect(store.load()).toBeNull();
  });

  it("rejects Buffer input like real safeStorage (v0.1.1 regression)", () => {
    const d = makeDeps();
    // The real Electron safeStorage throws on non-strings; the fake must too,
    // and the store must never pass a Buffer to encryptString.
    expect(() => d.safeStorage.encryptString(Buffer.from("{}"))).toThrow(
      /not of type 'String'/,
    );
    const store = createKeyStore(d);
    expect(() => store.save({ apiKey: "sk-1" })).not.toThrow();
    expect(store.load().apiKey).toBe("sk-1");
  });
});

describe("settings store", () => {
  it("defaults to empty and saves preferences as plain JSON", () => {
    const d = makeDeps();
    const store = createSettingsStore({ fs: d.fs, userDataPath: () => "/userdata" });
    expect(store.load()).toEqual({});
    store.save({ confirmEveryAction: false });
    expect(store.load()).toEqual({ confirmEveryAction: false });
    // a second save merges instead of overwriting unrelated preferences
    store.save({ theme: "dark" });
    expect(store.load()).toEqual({ confirmEveryAction: false, theme: "dark" });
    const onDisk = [...d.files.values()].pop().toString("utf8");
    expect(JSON.parse(onDisk).confirmEveryAction).toBe(false);
  });

  it("tolerates a missing or corrupt settings file", () => {
    const d = makeDeps();
    const store = createSettingsStore({ fs: d.fs, userDataPath: () => "/userdata" });
    expect(store.load()).toEqual({});
    d.files.set("/userdata/ozerfly-settings.json", Buffer.from("{not json"));
    expect(store.load()).toEqual({});
  });
});

describe("redactConfig", () => {
  it("never leaks the api key", () => {
    const out = redactConfig({ apiKey: "sk-secret", model: "m" });
    expect(JSON.stringify(out)).not.toContain("sk-secret");
  });
});
