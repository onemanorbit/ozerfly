# STATUS.md — session state (2026-12-19, v0.2.1 released)

## Current state

- **v0.2.1 IS PUBLISHED:** https://github.com/onemanorbit/ozerfly/releases/tag/v0.2.1 (PR #24 merged as `23e033e`, tag `v0.2.1`, release run 50432433820 success). Not a pre-release; not a draft.
  - Assets (no spaces): `Ozerfly-0.2.1.AppImage` (204,226,384 B), `Ozerfly-Setup-0.2.1.exe` (151,735,165 B), `Ozerfly-0.2.1.dmg` (191,152,464 B), `Ozerfly-0.2.1.zip` (422,153,799 B), `checksums.txt` (347 B).
  - Published checksums verified by downloading every asset and running `sha256sum -c checksums.txt`: all OK. The published AppImage was extracted (`--appimage-extract`, not run): `resources/app.asar` contains `src/renderer/vad.js`, `src/renderer/renderer.js`, `src/agent/voice.js`, `src/agent/model.js`, `src/main.js`; `resources/app.asar.unpacked/node_modules` still has `@xenova`, `onnxruntime-node`, `@nut-tree-fork`, `clipboardy`, `sharp`, `@img`.
  - Release run 50432433820 needed one rerun of `build (macos-x64)` (attempt 2): the first attempt's build succeeded but `actions/upload-artifact` timed out (`CreateArtifact`) — a GitHub transient; attempt 2 and the `release` job succeeded.
  - `main` CI run for `23e033e` (50431167176) was fully green before tagging, including the Whisper test and the packaged-app e2e job; PR #24 CI run (50430671026) was fully green.
- **v0.2.0 is now a pre-release** with a note at the top of its body: "Superseded by v0.2.1" explaining the voice-approval removal, silence auto-stop, acts-without-asking default and Test key fix. v0.1.1 and v0.1.0 remain pre-releases with their do-not-use warnings.
- **v0.2.1 "Skydive mode" contents (all merged via PR #24):**
  1. **Voice: one press, hands free.** Press the mic button or `Ctrl+Alt+V` once and speak; an energy-based silence detector (`src/renderer/vad.js`, `SilenceDetector`) stops recording after ~1.5 s of silence (30 s maximum); pressing again stops early and transcribes. Transcript runs immediately unless "Review the transcript first" is on.
  2. **Acts without asking.** "Ask before every click, key press and typing" defaults to off (setting kept). Sensitive actions always pause for a **click**: risky typed text, any click/key/typing the model marks `"sensitive": true` (sending a message, deleting, buying/paying, submitting a form, installing or running a command), and clicks whose note mentions send, delete, remove, buy, pay, checkout, submit, install or confirm.
  3. **Voice approvals removed entirely.** No mic listening for yes/no; `matchVoiceApproval`/`parseVoiceCommand` deleted; approvals are click-only and the UI says so.
  4. **Stop works at any time.** `Ctrl+Alt+S` / `Cmd+Alt+S` is registered for the whole session; "Task running — press Ctrl+Alt+S to stop." is shown while a task runs.
  5. **Test key fixed for reasoning models.** `max_tokens: 500`; any HTTP 2xx counts as a working key (empty `content` is fine); classification in `classifyTestKeyResponse`.
  6. **Docs.** README, SECURITY.md, website: "acts without asking; pauses for sensitive actions like sending, deleting or paying"; no voice approvals. `DECISIONS.md` row 17 updated (Stop registered at startup) and rows 47–52 added. Release notes updated.
- **Tests:** `npx vitest run` → 135 passed | 1 skipped (136) locally (Linux). New `tests/vad.test.js` (silence auto-stop on synthetic audio, 30 s cap, quiet noise, 16 kHz); expanded `tests/prompts.test.js`, `tests/loop.test.js`, `tests/voice.test.js` (no voice approvals anywhere), `tests/model.test.js` (Test key classification). `tests/e2e/e2e.js`: packaged app — ordinary click/type run without asking, the model-marked sensitive Enter pauses and is approved by exactly one click; passed in CI.

## Open issues

- #16 Claude provider, #17 Gemini provider (not started; wait for owner instructions).
- #19 Unparsable model replies; #20 Wayland help text — still open.
- #18 "save your key first" message — fixed in v0.2.0, closed.

## Owner instructions in force

- Never run the app or e2e tests on the owner's real display; virtual display (Xvfb) + temporary HOME only; run those tests in GitHub CI only (Xvfb is not installed on the owner's machine and must not be installed there).
- Never `sudo` / install system packages locally.
- No other features unless instructed.
- Unattended permission: branch/commit/push/PR/merge/tag/release without asking; record judgment calls in `DECISIONS.md`.
- Stop after 6 hours at the latest for the v0.2.1 task.

## What is left after v0.2.1

1. Demo GIF in a virtual display with a real vision model — blocked: no NVIDIA key, no Xvfb/ffmpeg on the owner's machine (BLOCKED.md).
2. Apple-chip macOS build when a runner is available; npm publish (no token); signing certs; real-machine verification (BLOCKED.md).
3. Pro waitlist pinned GitHub issue + launch posts — owner-side, after release.
4. Remaining features (saved tasks, local MCP server, plugin packaging, built-in Claude/Gemini providers) — not started; wait for owner instructions.

## Notes

- Voice CI step installs `espeak-ng`, renders "hello world" to a WAV, sets `OZERFLY_WHISPER_WAV` and `OZERFLY_MODEL_DIR`, and runs `xvfb-run -a npx vitest run tests/voice.whisper.test.js`; espeak-ng's robotic voice can come out as "the low world.", so the assertion accepts either word.
- The macOS GitHub runner was slow on the main CI run (`actions/checkout` took ~11 minutes) but recovered; e2e/whisper/tests all passed.
- Release workflow notes now mention sensitive-only click approvals, voice silence auto-stop, Test key for reasoning models and the always-on Stop hotkey.
- Model cache lives in `app.getPath("userData")/whisper-models` because the asar is read-only.
