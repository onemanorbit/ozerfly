# TESTING.md — what passed, what failed, what cannot be tested in CI

Last updated: 2026-12-17 (v0.1.1). All testing runs in GitHub Actions on free standard runners. No testing is done on the owner's laptop. CI uses the built-in fake model only — no API key is ever present in CI.

## Test matrix

| What | Where | How |
| --- | --- | --- |
| Unit tests (action loop, model adapter, prompt-injection guards, key mapping, HiDPI mapping, key store, approval logic, session detection) | ubuntu-latest, windows-latest, macos-15-intel | vitest, fake model + fake driver, no display needed |
| Real-driver test: real screenshot + real mouse/keyboard | ubuntu-latest (Xvfb), windows-latest | `tests/real/harness.js` in Electron: valid PNG of the screen (window colour change verified in pixels), textarea click, typing, Enter, Ctrl+A + key-release check, button click, scroll (Linux also at HiDPI scale 2) |
| Linux X11 app smoke test | ubuntu-latest | Xvfb virtual display, real Electron window, `OZERFLY_SMOKE` mode, fake model |
| Windows/macOS app smoke test | windows-latest, macos-15-intel | real Electron window on the runner's GUI session, fake model |
| Packaging (AppImage / NSIS / DMG+zip) | per-OS standard runners | electron-builder dry build on every push |
| Static security scanning | ubuntu-latest | CodeQL (JavaScript) |

## What the real-driver test proves

- Screenshot: base64 decodes to a complete PNG (signature, IHDR dimensions, IEND), dimensions match the reported size and the display aspect, and the captured pixels change when the test window's background changes (so the model gets a real image of the screen, not `[object Object]` or a stale/blank frame).
- Input: a click lands inside the expected element at the expected coordinates; typing "hello" reaches the textarea; Enter sends an `Enter` keydown; Ctrl+A selects all, and typing afterwards replaces the selection (proving every key is released and no modifier stays held); scrolling produces a `wheel` event and moves `scrollTop`.
- HiDPI: on Linux the same test runs with `--force-device-scale-factor=2`, where the screenshot is 1280x800 pixels while Electron's display size is 640x400 DIP; clicks are mapped from screenshot pixels to the input coordinate space and verified to land in the window.

## Passed in CI

PR #10 CI run 50037995886 (v0.1.1):

| Check | Linux (ubuntu-latest) | Windows (windows-latest) | macOS (macos-15-intel) |
| --- | --- | --- | --- |
| Unit tests (96) | pass | pass | pass |
| Real-driver test: screenshot PNG of screen, click, type, Enter, Ctrl+A + release, button click, scroll | pass at scale 1 (Xvfb 1280x800) and HiDPI scale 2 (screenshot 1280x800 px, display 640x400 DIP) | pass (display 1024x768; scroll deltaY 2.5) | not run (macOS CI cannot post CGEvents without Accessibility permission) |
| App smoke test (window opens, fake model) | pass (Xvfb) | pass | pass |
| Installer builds | pass (AppImage) | pass (NSIS Setup exe) | pass (DMG + zip) |
| CodeQL | pass | — | — |

Local verification on this machine (Linux x64, real X11 display): unit tests 96/96 passed; `tests/real/harness.js` passed at scale 1 (1366x768) and HiDPI scale 2 (screenshot 1366x768 px, display 683x384 DIP); `electron-builder --linux AppImage` produced `Ozerfly-0.1.1.AppImage`.

Release run 50041833487 (tag `v0.1.1`): all three builds (AppImage, NSIS Setup exe, Intel DMG + zip) succeeded; the Linux leg ran the real-driver test before packaging (passed); the release job verified installer names have no whitespace, `checksums.txt` names match the published files exactly, and `sha256sum -c` passed for all four assets.

Release run 50032262683 (tag `v0.1.0`): unit tests 55/55 and packaging passed on Linux, Windows and Intel macOS; the v0.1.0 app was later found broken with a real model (see below) and v0.1.1 fixes those bugs.

## Failed in CI

- **v0.1.0 was broken with a real model** (reported by the owner, not caught by the old CI): the screenshot was sent to the model as `[object Object]` (NativeImage was not converted with `toPNG()`), named keys did not map to nut-js `Key` members (and `Key.Escape` is `0`), keys were never released, and `mouse.scrollAmount` did not exist. Fixed in v0.1.1; the real-driver test now covers screenshots, keys, key release and scrolling. v0.1.0 is marked pre-release with a do-not-use warning.
- **macOS runner acquisition is intermittent.** GitHub returned "The job was not acquired by Runner of type hosted even after multiple attempts" after ~15 minutes in runs 49766547974, 49773294561, 49785954898, 49821344685, 49834988242, 49869291004 and 50030652304 (macos-13, macos-15 and macos-15-intel), including one retry after a 30-minute wait. The `v0.1.0` release run and the docs PR run did acquire the Intel runner. Apple-chip runners (macos-15 / macos-13) were never acquired, so there is no Apple-chip build yet; the Intel build is labelled experimental and untested on Apple-chip Macs. macOS (Intel) jobs are required checks again.

## Cannot be tested in CI (and what we do instead)

| Gap | Why | Mitigation |
| --- | --- | --- |
| Real model vision quality | No API key in CI by design | Fake model scripts mirror the real wire format; the screenshot payload is now verified as a real PNG in the real-driver test; vision rejection errors are detected and surfaced |
| Real mouse/keyboard on macOS | Posting CGEvents requires Accessibility permission, which CI cannot grant | macOS gets unit tests + smoke test + packaging; input is tested on Linux/Xvfb and Windows; macOS marked experimental |
| Wayland behaviour | Basic Wayland support not built yet; needs a headless compositor test once it exists | Wayland is detected and refused with a clear message; detection is unit-tested |
| Installer double-click experience (SmartScreen, Gatekeeper, AppImage permissions) | Needs real machines | Builds + checksums verified in CI (checksums.txt names must match the published assets exactly, hashes checked with `sha256sum -c`); platforms marked experimental |
| Multi-monitor, unusual screen sizes | Runner displays are single/primary | Coordinates are clamped; HiDPI (scale 2) mapping is tested in CI; primary display is captured |
| Global hotkey conflicts on real desktops | Runner-specific | Hotkey is registered only while a task runs |
| Signing/notarisation | No certificates (blocked, see BLOCKED.md) | Checksums published with every release |

## Experimental label rule

Any platform or feature not verified on a real machine keeps the **experimental** label in the README, no matter how green CI is. Today that is: **all platforms** — Linux X11 (CI-verified with the real driver on a virtual display), Windows (CI-verified with the real driver) and macOS (unit/smoke/packaging only). The README states: "Early release: tested in CI, not yet verified on real machines."
