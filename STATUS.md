# STATUS.md — session state (2026-12-17)

## Current state

- **v0.1.0 is marked pre-release with a do-not-use warning** at the top of its release notes (it is broken with a real model: `[object Object]` screenshot, dead key names, broken scrolling).
- **v0.1.1 IS PUBLISHED:** https://github.com/onemanorbit/ozerfly/releases/tag/v0.1.1 (PR #10 merged as 2b83d61, tag `v0.1.1`, release run 50041833487, success).
  - Assets (no spaces in names): `Ozerfly-0.1.1.AppImage`, `Ozerfly-Setup-0.1.1.exe`, `Ozerfly-0.1.1.dmg`, `Ozerfly-0.1.1.zip`, `checksums.txt`.
  - Published checksums verified by downloading every asset and running `sha256sum -c checksums.txt`: all OK; names match the release assets exactly.
  - Release job also ran the real-driver test on Linux (passed) before packaging.
- Fixes in v0.1.1:
  1. Screenshot: `thumbnail.isEmpty()` check + `thumbnail.toPNG().toString("base64")`; model coordinates clamped to the PNG pixel size (no more `[object Object]`).
  2. Keys: names mapped to real nut-js `Key` members (`enter`→`Key.Return`, escape with `Key.Escape === 0` handled, arrows, delete, digits, letters, modifiers incl. platform `cmd`), every key released after pressing (even on failure).
  3. Scroll: `mouse.scrollUp` / `mouse.scrollDown`.
  4. Approval: asks before every click, key press and typing by default; a clearly labelled checkbox in the app turns per-action prompts off (risky typing still asks when off). Ozerfly hides its window while capturing and acting, shows it only for approvals and after the task.
  5. HiDPI: screenshot-pixel → nut-js coordinate mapping, verified at `--force-device-scale-factor=2` in CI.
  6. New real-driver test `tests/real/harness.js`: real PNG screenshot of the screen (colour-change check), click, typing, Enter, Ctrl+A + release check, button click, scroll — run on Linux/Xvfb (scale 1 + 2) and Windows in CI and in the release Linux build.
  7. README, website (docs/index.html), SECURITY.md, LAUNCH drafts and TESTING.md updated to match the code; installer names have no spaces (`Ozerfly-0.1.1.AppImage`, `Ozerfly-Setup-0.1.1.exe`, `Ozerfly-0.1.1.dmg`, `Ozerfly-0.1.1.zip`); release job verifies `checksums.txt` names equal the published files and verifies hashes.
- Version bumped to 0.1.1 in package.json / package-lock.
- v0.1.1 PR CI run 50039333957: all required checks green (unit tests on ubuntu/windows/macos-15-intel, real-driver tests on ubuntu scale 1 + 2 and Windows, smoke, packaging, CodeQL). One macOS packaging flake (`hdiutil: couldn't eject disk2 - Resource busy`) passed on rerun.

## What is left (BUILD.md order, after v0.1.1 release)

1. **Pro waitlist** (after release): pinned GitHub issue + "Join the Pro waitlist" links in README/website → Tally form https://tally.so/r/jeMoq9; Pro planned, not available, unlocks at 50 sign-ups, $29/month.
2. **Demo GIF** in a virtual display with a real vision model — blocked: no NVIDIA key, no sudo for Xvfb/ffmpeg on the old dev machine (here a real X display exists, but no key). BLOCKED.md #1/#2.
3. **Voice commands**, **saved tasks**, **local MCP server**, plugin packaging, **built-in Claude/Gemini providers** — not started (owner instruction: no other features while fixing v0.1.1).
4. Optional: Apple-chip Mac build when a runner is available; npm publish; signing certs; real-machine verification of Linux/Windows/macOS.

## Notes

- Release workflow order: CI green → merge PR #10 (squash) → `git tag v0.1.1` + push tag → Release workflow builds AppImage, Setup exe, DMG/zip, verifies checksums, publishes.
- No secrets in the repo; CI uses the fake model only.
