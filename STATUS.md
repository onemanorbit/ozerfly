# STATUS.md — session state (2026-12-19, v0.2.2 released)

## Current state

- **v0.2.2 IS PUBLISHED:** https://github.com/onemanorbit/ozerfly/releases/tag/v0.2.2 (PR #26 merged as `f35ac24`, tag `v0.2.2`, release run 50459028288 success). Not a pre-release; not a draft.
  - Assets (no spaces): `Ozerfly-0.2.2.AppImage` (204,230,499 B), `Ozerfly-Setup-0.2.2.exe` (151,736,757 B), `Ozerfly-0.2.2.dmg` (191,155,028 B), `Ozerfly-0.2.2.zip` (422,155,766 B), `checksums.txt` (347 B).
  - Published checksums verified by downloading every asset and running `sha256sum -c checksums.txt`: all OK. The published AppImage was extracted (`--appimage-extract`, not run): `resources/app.asar` contains the v0.2.2 strings/markers (provider 503/410 plain messages, `ozerfly-settings.json`, `"version": "0.2.2"`, `nvidia/nemotron-3.5-super-vl-120b-a12b`, `qwen/qwen3.8-27b`).
  - Main CI run for `f35ac24` (50456363718) fully green; PR #26 CI run (50455695161) fully green, including the extended packaged-app e2e.
- **v0.2.1 is now a pre-release** with a note at the top of its body: "Superseded by v0.2.2" explaining the settings-persistence fix, key reuse, presets, provider retries and Enter-to-send approval. v0.2.0, v0.1.1 and v0.1.0 remain pre-releases.
- **v0.2.2 contents (all merged via PR #26):**
  1. **Settings survive updates.** Non-secret config (`provider`, `baseUrl`, `model`) is stored in `ozerfly-settings.json` as well as the encrypted key blob; `createConfigStore` migrates legacy key-only installs and keeps the API key only in the OS keychain. Renderer `init()` restores the provider select and model field. Unit tests: legacy upgrade, keychain locked, preserving unrelated settings; e2e restarts the packaged app and checks the restored UI.
  2. **Change provider/model without re-entering the stored key.** Save/Test key accept an empty key field when `hasKey`; changing provider or model auto-saves with the stored key; main Test key falls back to the stored key. Covered by config-store tests and e2e (auto-save change + explicit Save with empty key field, server still sees the saved auth key).
  3. **Model presets refreshed.** Retired `meta/llama-3.2-90b-vision-instruct` and `llama-3.2-90b-vision-preview` removed; NVIDIA presets `nvidia/nemotron-3.5-super-vl-120b-a12b` (default) and `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`; OpenRouter `openai/gpt-4o-mini`, `google/gemini-3.5-flash`, `anthropic/claude-haiku-4.5`; Groq `qwen/qwen3.8-27b`; model placeholder names the live NVIDIA model. Source-scan tests forbid the retired names.
  4. **Provider errors.** `callModel` retries 503/other 5xx twice with short exponential backoff (500 ms, then 1 s, injectable), then shows plain messages: "Your AI provider is temporarily unavailable (503). Try again in a few minutes or switch provider." and "This model was retired by the provider; pick another model." for 410. Test key retries via `fetchWithRetry` with the same messages. Unit tests cover retries, delays, success on retry, no retry for 410/400/401, cancellation between retries.
  5. **Sensitive key-press notes.** `SENSITIVE_CLICK_NOTE` keywords now also apply to key actions (Enter to send pauses for a click); `SCRIPT_SUCCESS` fake key note changed to "press enter"; prompts and loop tests added.
  6. **Demo GIF workflow.** `.github/workflows/demo-gif.yml` (manual `workflow_dispatch`) + `tests/demo/run-demo.sh` + `tests/demo/demo.mjs`: builds the AppImage, runs on Xvfb + openbox + dbus/gnome-keyring, saves NVIDIA config via the UI, opens `mousepad`, records with ffmpeg, runs "Open the text editor and type hello from Ozerfly", verifies the editor text via Ctrl+A/Ctrl+C + xclip, converts to a GIF under 5 MB and uploads `demo-gif` artifact. **Two attempts (runs 50456391886 and 50458358800, 15 min apart) both failed with the real provider returning HTTP 503** ("Model call failed: Your AI provider is temporarily unavailable (503)…"); per instruction, recorded here and no GIF was added to the README. The workflow stays on `main` for future manual runs.
  7. **README comparison table + translations.** Sourced table vs OpenAI Skydive (price, platforms, open source, local voice, bring your own model, what the model sees) with links to OpenAI's announcement (Dec 14, 2026; Windows update Dec 18, 2026), help centre and Pro-tier page; `README.zh-CN.md`, `README.ja.md`, `README.es.md` added with language links at the top of all four READMEs. Website stale "macOS only" line corrected.
  8. **Docs/version.** `DECISIONS.md` rows 53–59 added; release notes updated; SECURITY known-limitations heading v0.2.2; package/lock version 0.2.2.
- **Tests:** `npx vitest run` → 151 passed | 1 skipped (152) locally (Linux). New config-store tests in `tests/store.test.js`; retry/message/preset tests in `tests/model.test.js`; key-note tests in `tests/prompts.test.js` and `tests/loop.test.js`. Extended `tests/e2e/e2e.js` passed in PR and main CI (packaged-app restart restore + key-free saves + sensitive Enter approval + input into the target window).

## Open issues

- #16 Claude provider, #17 Gemini provider (not started; wait for owner instructions).
- #19 Unparsable model replies; #20 Wayland help text — still open.
- #18 closed (fixed in v0.2.0); #21 and earlier issues closed.
- Demo GIF is still missing: the real NVIDIA model returned 503 twice; rerun `.github/workflows/demo-gif.yml` on `main` when the provider is healthy, then add `docs/demo.gif` to the README top with alt "Ozerfly doing a real task".

## Owner instructions in force

- Never run the app or e2e/demo tests on the owner's real display; virtual display (Xvfb) + temporary HOME only; run those tests in GitHub CI only (Xvfb is not installed on the owner's machine and must not be installed there).
- Never `sudo` / install system packages locally.
- No other features unless instructed.
- Unattended permission: branch/commit/push/PR/merge/tag/release without asking; record judgment calls in `DECISIONS.md`.
- Stop after 6 hours at the latest for the v0.2.2 task.

## What is left after v0.2.2

1. Demo GIF: workflow exists and failed only because NVIDIA returned 503 twice; retry later and add the GIF to README (top, alt "Ozerfly doing a real task") if it succeeds.
2. Apple-chip macOS build when a runner is available; npm publish (no token); signing certs; real-machine verification (BLOCKED.md).
3. Pro waitlist pinned GitHub issue + launch posts — owner-side, after release.
4. Remaining features (saved tasks, local MCP server, plugin packaging, built-in Claude/Gemini providers) — not started; wait for owner instructions.

## Notes

- The demo script waits up to 300 s for a task that already logged a model error; the workflow therefore took ~5 min per failed attempt. Future edits could stop early on `Model call failed`/`Stopped`, but it did not block the retry policy.
- **Post-release e2e fix (PR #28):** the packaged-app e2e restart step was flaky — the relaunched app could fail to bind the CDP port (`Address already in use`) while the first instance was still releasing it, so the test connected to the wrong renderer and reported "provider not restored". Fixed by giving each launch a fresh `--remote-debugging-port` (waiting for the old port to be released and skipping occupied ports) and by having `waitForRenderer` wait for the "Ozerfly ready" init log before reading the fields. Test-only change; no product code touched.
- Voice CI step installs `espeak-ng`, renders "hello world" to a WAV, sets `OZERFLY_WHISPER_WAV` and `OZERFLY_MODEL_DIR`, and runs `xvfb-run -a npx vitest run tests/voice.whisper.test.js`; its assertion accepts "world" or "hello".
- Release workflow notes updated for v0.2.2 (settings persistence, key-free saves, presets, friendly retries, Enter-to-send approval, README comparison/translations).
- Model cache lives in `app.getPath("userData")/whisper-models` because the asar is read-only.
