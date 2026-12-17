// API key storage. Keys are encrypted with Electron safeStorage, which uses the
// operating system keychain (libsecret on Linux, DPAPI on Windows, Keychain on
// macOS). Encrypted blobs live in the app's userData folder. Keys are never
// written to logs.

export function createKeyStore({ safeStorage, fs, userDataPath }) {
  const file = () => `${userDataPath()}/ozerfly.keys`;

  function check() {
    if (!safeStorage?.isEncryptionAvailable?.()) {
      const hint =
        process.platform === "linux"
          ? " On Linux this needs a running desktop keyring (dbus + gnome-keyring) and libsecret."
          : "";
      throw new Error(
        `OS keychain encryption is not available; cannot store the API key safely.${hint}`,
      );
    }
  }

  function readAll() {
    try {
      const raw = fs.readFileSync(file());
      // safeStorage.decryptString always returns a string.
      return JSON.parse(safeStorage.decryptString(raw));
    } catch {
      return {};
    }
  }

  function writeAll(data) {
    check();
    // safeStorage.encryptString only accepts a string (it throws on anything
    // else, exactly like the real Electron implementation).
    const json = JSON.stringify(data);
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

// Non-secret app preferences (e.g. whether every action asks for approval).
// Stored as plain JSON in the app's userData folder.
export function createSettingsStore({ fs, userDataPath }) {
  const file = () => `${userDataPath()}/ozerfly-settings.json`;

  function read() {
    try {
      const parsed = JSON.parse(fs.readFileSync(file(), "utf8"));
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  return {
    load() {
      return read();
    },
    save(partial) {
      const next = { ...read(), ...partial };
      fs.mkdirSync(userDataPath(), { recursive: true });
      fs.writeFileSync(file(), JSON.stringify(next, null, 2));
      return next;
    },
  };
}

// Redact helper used anywhere a config might be logged.
export function redactConfig(config) {
  if (!config) return config;
  return { ...config, apiKey: config.apiKey ? "***" : undefined };
}
