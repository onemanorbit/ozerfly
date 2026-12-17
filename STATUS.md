# STATUS.md — session state (2026-12-17, v0.1.2 released)

## Current state

- **v0.1.2 IS PUBLISHED:** https://github.com/onemanorbit/ozerfly/releases/tag/v0.1.2 (PR #12 merged as 251da79, tag `v0.1.2`, release run 50067816941 success). Not a pre-release; not a draft.
  - Assets (no spaces): `Ozerfly-0.1.2.AppImage`, `Ozerfly-Setup-0.1.2.exe`, `Ozerfly-0.1.2.dmg`, `Ozerfly-0.1.2.zip`, `checksums.txt`.
  - Published checksums verified by downloading every asset and running `sha256sum -c checksums.txt`: all OK; names match the release assets exactly.
  - Release job ran the real-driver test on Linux before packaging (passed); CI also ran the new packaged-app e2e job (PR CI run 50066945199, all required checks green).
- **v0.1.1 remains pre-release with a do-not-use warning** (could not save an API key: `safeStorage.encryptString` was given a Buffer; the real Electron API only accepts strings). **v0.1.0 also remains pre-release with its warning.**
- All four v0.1.2 fixes landed:
  1. `src/agent/store.js` passes the JSON string to `safeStorage.encryptString`; the test fake throws on non-strings like the real one, with a regression test.
  2. Packaged-app e2e test (`tests/e2e/e2e.js` + `tests/e2e/run-ci.sh`, required CI job `e2e (packaged app + keychain)`): the packaged AppImage runs on Xvfb with a real keychain (private dbus + gnome-keyring, isolated temp HOME, default keyring unlocked via stdin), openbox, and a local mock OpenAI-compatible server; it saves a key through the UI, runs a task, clicks Approve per action, and asserts the text + Enter arrive in another window and the key is encrypted on disk. **Runs in CI only — never on a real display** (owner instruction; it injects real input).
  3. Model requests have a 60 s timeout and accept an abort signal; Stop (button/hotkey) cancels an in-flight request, resolves a pending approval as "no", interrupts `wait`, and drops any approved-but-unexecuted action before it runs.
  4. Pro waitlist link https://tally.so/r/jeMoq9 added to README and website with a privacy note.
- Unit tests: 104 passing locally (Linux). e2e runs in GitHub CI only.

## Owner instructions in force

- Never run the app or e2e tests on the owner's real display; virtual display (Xvfb) + temporary HOME only; if Xvfb is unavailable locally, run those tests in GitHub CI only (it is: Xvfb is not installed on the owner's machine and must not be installed there).
- No other features while fixing v0.1.2.
- Release v0.1.2 only after these tests pass. Stop and report when done.

## What is left after v0.1.2

1. Demo GIF in a virtual display with a real vision model — blocked: no NVIDIA key, no Xvfb/ffmpeg on the owner's machine (BLOCKED.md).
2. Voice commands, saved tasks, local MCP server, plugin packaging, built-in Claude/Gemini providers — not started (owner: no other features).
3. Pro waitlist pinned GitHub issue + launch posts — owner-side, after release.
4. Apple-chip macOS build when a runner is available; npm publish; signing; real-machine verification.

## Notes

- Keyring recipe verified locally with a probe (safeStorage encrypt/decrypt round-trip true under `dbus-run-session` + `gnome-keyring-daemon --start --components=secrets -C <isolated dir>` + `printf "" | gnome-keyring-daemon --unlock`), using an isolated HOME so the owner's real keyring was never touched. The full e2e itself was not run on the owner's display; it runs in CI.
- Release workflow order: CI green (incl. e2e) → merge PR → `git tag v0.1.2` + push → Release workflow builds, verifies checksums, publishes.
