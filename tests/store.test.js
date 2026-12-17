import { describe, it, expect, vi } from "vitest";
import { createKeyStore, createSettingsStore, redactConfig } from "../src/agent/store.js";

function makeDeps() {
  const files = new Map();
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (buf) =>
      Buffer.concat([Buffer.from("enc:"), Buffer.from(buf.toString("base64"))]),
    decryptString: (buf) => Buffer.from(buf.subarray(4).toString("utf8"), "base64"),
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
