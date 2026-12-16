// API key storage. Keys are encrypted with Electron safeStorage, which uses the
// operating system keychain (libsecret on Linux, DPAPI on Windows, Keychain on
// macOS). Encrypted blobs live in the app's userData folder. Keys are never
// written to logs.

export function createKeyStore({ safeStorage, fs, userDataPath }) {
  const file = () => `${userDataPath()}/ozerfly.keys`;

  function check() {
    if (!safeStorage?.isEncryptionAvailable?.()) {
      throw new Error("OS keychain encryption is not available; cannot store the API key safely.");
    }
  }

  function readAll() {
    try {
      const raw = fs.readFileSync(file());
      return JSON.parse(safeStorage.decryptString(raw).toString("utf8"));
    } catch {
      return {};
    }
  }

  function writeAll(data) {
    check();
    const json = Buffer.from(JSON.stringify(data), "utf8");
    fs.mkdirSync(userDataPath(), { recursive: true });
    fs.writeFileSync(file(), safeStorage.encryptString(json));
  }

  return {
    save(config) {
      const all = readAll();
      all.settings = { ...all.settings, ...config };
      writeAll(all);
    },
    load() {
      const { settings } = readAll();
      return settings || null;
    },
    clear() {
      const all = readAll();
      delete all.settings;
      writeAll(all);
    },
  };
}

// Redact helper used anywhere a config might be logged.
export function redactConfig(config) {
  if (!config) return config;
  return { ...config, apiKey: config.apiKey ? "***" : undefined };
}
