# STATUS.md — session state (2026-12-17)

## Current state

- **v0.1.0 IS PUBLISHED:** https://github.com/onemanorbit/ozerfly/releases/tag/v0.1.0 (tag `v0.1.0`, release run 50032262683, success).
  - Assets: `Ozerfly-0.1.0.AppImage` (Linux X11), `Ozerfly.Setup.0.1.0.exe` (Windows), `Ozerfly-0.1.0.dmg` + `Ozerfly-0.1.0-mac.zip` (Intel Mac), `checksums.txt` with an entry for all four.
- **PR #8 merged** into `main` (squash, 1713aaf); `fix/ci-test-bugs-docs` is merged.
- **macOS build passed** in the release run (macos-15-intel runner was acquired): unit tests + DMG/zip build. macOS Intel jobs are **required checks again** (`test (macos-15-intel)`, `package dry-run (macos-15-intel)`), and the release notes/README describe the Intel Mac build as experimental, unsigned, untested on Apple-chip Macs with an Apple-chip build coming.
- **Apple-chip runners (macos-15 / macos-13) were never acquired** — Apple-chip build is still "coming" (BLOCKED.md #3).
- Release notes/README wording matches the shipped state (all three platforms in this release).

## What was done (whole project so far)

- Electron desktop agent (v0.1.0): screenshot → one model action → execute → verify loop; caps (25 steps, 40 MiB screenshots); global stop hotkey; approval gates for risky typing; screen text as data; OpenAI-compatible provider adapter; OS-keychain key storage; Wayland refused with clear message; fake model for demos/CI.
- 55 unit tests (pass on all three OS runners in the release run), Electron smoke test on Xvfb (Linux), packaging dry-runs on all OSes, CodeQL.
- All critical/high Dependabot alerts fixed; 21 moderates documented in SECURITY.md; secret scanning, push protection, Dependabot, CodeQL, branch protection (macOS required again) enabled.
- Repo `onemanorbit/ozerfly`: AGPL-3.0, topics, description, GitHub Pages (https://onemanorbit.github.io/ozerfly/), README/GAPS/DECISIONS/TESTING/SECURITY/BLOCKED/LAUNCH drafts/CLA draft.

## What is left (BUILD.md order)

1. **Pro waitlist** (after release): pinned GitHub issue + "Join the Pro waitlist" links in README and website → Tally form https://tally.so/r/jeMoq9; state Pro planned, not available, unlocks at 50 sign-ups, $29/month, privacy note; issue as second option.
2. **Demo GIF** in a virtual display with a real vision model — blocked: no NVIDIA key found anywhere, no sudo to install Xvfb/ffmpeg (BLOCKED.md #1/#2).
3. **Voice commands** (push-to-talk; local Whisper or Whisper-compatible endpoint with user key; confirm/edit transcript; mocked tests; experimental; never save audio).
4. **Saved tasks** that can be replayed.
5. **Local MCP server**, then plugin packaging for ChatGPT/Codex and Claude (check official specs first; approvals/caps/hotkey enforced inside Ozerfly; no network exposure by default; directory listing drafts only).
6. **Built-in Claude (Anthropic Messages API) and Gemini providers** with image input, mocked tests, experimental until real keys.
7. Optional: Apple-chip Mac build when a runner is available; npm publish (owner npm account); signing certs; real-machine verification.

## Notes

- No secrets in the repo; CI uses the fake model only.
- Docs PR for the post-release state is on branch `docs/post-release-v0.1.0` (README macOS row, TESTING.md results, DECISIONS #23, BLOCKED #3, STATUS.md).
