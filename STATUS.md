# STATUS.md — session state (2026-12-18, v0.2.0 released)

## Current state

- **v0.2.0 IS PUBLISHED:** https://github.com/onemanorbit/ozerfly/releases/tag/v0.2.0 (PR #22 merged as `ddcdabf`, tag `v0.2.0`, release run 50287085836 success). Not a pre-release; not a draft.
  - Assets (no spaces): `Ozerfly-0.2.0.AppImage`, `Ozerfly-Setup-0.2.0.exe`, `Ozerfly-0.2.0.dmg`, `Ozerfly-0.2.0.zip`, `checksums.txt`.
  - Published checksums verified by downloading every asset and running `sha256sum -c checksums.txt`: all OK; names match the release assets exactly. The published AppImage was extracted (`--appimage-extract`, not run) and contains `resources/app.asar.unpacked/node_modules/@xenova/transformers`, `onnxruntime-node` (napi-v3 for linux/darwin/win32), `sharp`/`@img`, `@nut-tree-fork` and `clipboardy`.
  - Main CI run for `ddcdabf` (50285787125) was fully green before tagging, including the Whisper test (`✓ transcribes spoken English from a WAV file`) and the packaged-app e2e job.
- **v0.2.0 contents (all merged via PR #22):**
  1. **Voice control, local and private.** Push-to-talk via the mic button or `Ctrl+Alt+V`; audio is captured with Web Audio PCM in the renderer and transcribed in the **main process** with `@xenova/transformers` (`Xenova/whisper-tiny.en` by default, `whisper-base.en` selectable). The model downloads once from Hugging Face with progress in the UI and is cached in `userData/whisper-models` (override: `OZERFLY_MODEL_DIR`) so voice works offline afterwards; audio never leaves the machine.
  2. **Voice execution model.** Transcript fills the task box and runs (unless "review transcript first" is on); short replies via `window.speechSynthesis` (off switch, silent on failure); spoken "yes/approve" / "no/decline/stop" answered only while an approval prompt is open (listens at most once per 1.5 s over the last ~2.5 s, needs ≥1.5 s of audio; speech at any other time is never an approval).
  3. **First-run panel + Test key.** Shown until a key is saved: suggested vision models per provider (NVIDIA default `nvidia/nemotron-3.5-super-vl-120b-a12b`), a **Test key** button (one tiny vision request; reports works / rejected / model cannot read images / error), free-key links, and a "Save your API key first" message when a task is started without a key.
  4. **Smaller screenshots + timings.** Screenshots downscaled to longest side 1280 and encoded as JPEG q70 with Electron `nativeImage` (no native image dependency); each step logs its duration in seconds.
  5. **Packaging.** `asarUnpack` for `onnxruntime-node`, `@xenova/transformers`, `@img`, `sharp`; macOS microphone usage string; `sharp` pinned via npm override to 0.35.x (no `binding.gyp`).
  6. **Docs.** README + website voice claims and offline FAQ; remaining AGPL-3.0/CLA wording cleaned up for Apache-2.0; `DECISIONS.md` rows 38–46.
- **Also merged since v0.1.2:** licence switch AGPL-3.0 → Apache-2.0 (PR #21, `f0fc353`), community files (PR #15), how-it-works GIF (PR #14).
- **v0.1.1 remains pre-release with a do-not-use warning** (could not save an API key: `safeStorage.encryptString` was given a Buffer; the real Electron API only accepts strings). **v0.1.0 also remains pre-release with its warning.**
- **Tests:** `npx vitest run` → 120 passed | 1 skipped (121) locally (Linux). New `tests/voice.test.js` (16 tests) and CI-gated `tests/voice.whisper.test.js`; CI adds a Linux-only "Whisper voice test" step (espeak-ng → WAV → real model → transcript contains "world"|"hello") and the existing packaged-app e2e job still passes.

## Open issues

- #16 Claude provider, #17 Gemini provider (not started; owner said no other features during v0.2.0).
- #18 Better "save your key first" message — addressed in v0.2.0 (first-run panel + message); issue still open.
- #19 Unparsable model replies; #20 Wayland help text — still open.

## Owner instructions in force

- Never run the app or e2e tests on the owner's real display; virtual display (Xvfb) + temporary HOME only; run those tests in GitHub CI only (Xvfb is not installed on the owner's machine and must not be installed there).
- Never `sudo` / install system packages locally.
- No other features unless instructed.
- Unattended permission: branch/commit/push/PR/merge/tag/release without asking; record judgment calls in `DECISIONS.md`.

## What is left after v0.2.0

1. Demo GIF in a virtual display with a real vision model — blocked: no NVIDIA key, no Xvfb/ffmpeg on the owner's machine (BLOCKED.md).
2. Apple-chip macOS build when a runner is available; npm publish (no token); signing certs; real-machine verification (BLOCKED.md).
3. Pro waitlist pinned GitHub issue + launch posts — owner-side, after release.
4. Remaining features (saved tasks, local MCP server, plugin packaging, built-in Claude/Gemini providers) — not started; wait for owner instructions.
5. Issue #18 can be closed (fixed in v0.2.0); #19/#20/#16/#17 remain.

## Notes

- Voice CI step installs `espeak-ng`, renders "hello world" to a WAV, sets `OZERFLY_WHISPER_WAV` and `OZERFLY_MODEL_DIR`, and runs `xvfb-run -a npx vitest run tests/voice.whisper.test.js`; espeak-ng's robotic voice can come out as "the low world.", so the assertion accepts either word.
- Local Whisper verification (no audio device/speaker needed): a 48 kHz sine WAV went through `wavToInt16` → `resampleTo16k` → `transcribeAudio` with the tiny model (downloaded to `/tmp/opencode/model-cache`, later removed) and produced `[Music]`.
- Release workflow now mentions voice control and the first-run key test in the release notes.
- Model cache lives in `app.getPath("userData")/whisper-models` because the asar is read-only.
