# STATUS.md — session state (2026-12-17, v0.1.2 work)

## Current state

- **v0.1.1 is marked pre-release with a do-not-use warning** (it could not save an API key: `safeStorage.encryptString` was given a Buffer; the real Electron API only accepts strings).
- **v0.1.2 work in progress** on branch `fix/v0.1.2-keychain-e2e-timeout` (PR pending):
  1. `src/agent/store.js` passes the JSON string to `safeStorage.encryptString`; the test fake throws on non-strings like the real one, with a regression test.
  2. New packaged-app e2e test (`tests/e2e/e2e.js` + `tests/e2e/run-ci.sh`, new CI job `e2e (packaged app + keychain)`): the packaged AppImage runs on Xvfb with a real keychain (private dbus + gnome-keyring, isolated temp HOME, empty-password unlocked keyring), openbox, and a local mock OpenAI-compatible server; it saves a key through the UI, runs a task, clicks Approve, and asserts the text + Enter arrive in another window and the key is encrypted on disk. **Runs in CI only — never on a real display** (owner instruction; it injects real input).
  3. Model requests have a 60 s timeout and accept an abort signal; Stop (button/hotkey) cancels an in-flight request, resolves a pending approval as "no", interrupts `wait`, and drops any approved-but-unexecuted action.
  4. Pro waitlist link https://tally.so/r/jeMoq9 added to README and website with a privacy note.
- Unit tests: 104 passing locally (Linux). The e2e and the full CI matrix run on GitHub only.
- Version bumped to 0.1.2. Release only after all CI checks (including the new e2e job) pass; then tag `v0.1.2`, watch the Release workflow, verify assets/checksums.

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
