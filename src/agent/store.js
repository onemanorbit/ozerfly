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

// Non-secret config (provider, baseUrl, model) lives in both places: the
// plain settings file (so it survives keychain hiccups and app upgrades) and
// the encrypted key blob (so older versions and downgrades still see it). The
// API key itself stays only in the encrypted key blob. A legacy install that
// only has the key blob is migrated automatically on first load.
export function createConfigStore({ keyStore, settingsStore }) {
  const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

  function readSettings() {
    try {
      return settingsStore.load() || {};
    } catch {
      return {};
    }
  }

  function readLegacy() {
    try {
      return keyStore.load() || {};
    } catch {
      return {};
    }
  }

  function load() {
    const settings = readSettings();
    const legacy = readLegacy();
    const hasLegacy = hasOwn(legacy, "provider") || hasOwn(legacy, "baseUrl") || hasOwn(legacy, "model");
    const hasSettings = hasOwn(settings, "provider") || hasOwn(settings, "baseUrl") || hasOwn(settings, "model");

    if (hasLegacy && !hasSettings) {
      // Upgrade from v0.2.0 and earlier: non-secret config lived only inside
      // the encrypted key blob. Persist it to the settings file so it survives
      // future keychain or upgrade problems.
      try {
        settingsStore.save({
          provider: legacy.provider ?? "",
          baseUrl: legacy.baseUrl ?? "",
          model: legacy.model ?? "",
        });
      } catch {
        // Still return the legacy values; the next load will retry.
      }
    }

    const source = hasSettings ? settings : legacy;
    const provider = typeof source.provider === "string" ? source.provider : "";
    const baseUrl = typeof source.baseUrl === "string" ? source.baseUrl : "";
    const model = typeof source.model === "string" ? source.model : "";
    const apiKey = typeof legacy.apiKey === "string" ? legacy.apiKey : "";
    return { provider, baseUrl, model, apiKey, hasKey: Boolean(apiKey) };
  }

  function save(config) {
    const c = config || {};
    const provider = typeof c.provider === "string" ? c.provider : "";
    const baseUrl = typeof c.baseUrl === "string" ? c.baseUrl : "";
    const model = typeof c.model === "string" ? c.model : "";
    const newKey = typeof c.apiKey === "string" ? c.apiKey : "";
    if (!baseUrl) throw new Error("Base URL is required.");
    if (!model) throw new Error("Model name is required.");
    const existing = load();
    const apiKey = newKey || existing.apiKey;
    if (!apiKey) throw new Error("An API key is required to save.");

    if (newKey) {
      // A new key must be stored successfully before anything changes.
      keyStore.save({ provider, baseUrl, model, apiKey });
      settingsStore.save({ provider, baseUrl, model });
    } else {
      // Provider/model changed but the stored key is reused. Save the visible
      // settings first (the key is already in the keychain), then sync the
      // encrypted copy best-effort so downgrades keep working.
      settingsStore.save({ provider, baseUrl, model });
      try {
        keyStore.save({ provider, baseUrl, model, apiKey });
      } catch {
        // Keychain unavailable right now; the settings file still has the
        // change and the existing key remains untouched in the keychain.
      }
    }
    return { provider, baseUrl, model, hasKey: true };
  }

  function publicState() {
    const cfg = load();
    if (!cfg.provider && !cfg.baseUrl && !cfg.model && !cfg.hasKey) return null;
    return { provider: cfg.provider, baseUrl: cfg.baseUrl, model: cfg.model, hasKey: cfg.hasKey };
  }

  function clear() {
    keyStore.clear();
    try {
      settingsStore.save({ provider: undefined, baseUrl: undefined, model: undefined });
    } catch {
      // Ignore settings write errors during a clear.
    }
  }

  return { load, save, clear, publicState };
}

// Redact helper used anywhere a config might be logged.
export function redactConfig(config) {
  if (!config) return config;
  return { ...config, apiKey: config.apiKey ? "***" : undefined };
}
