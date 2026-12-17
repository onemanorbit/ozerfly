# TESTING.md — what passed, what failed, what cannot be tested in CI

Last updated: 2026-12-16 (initial v0.1.0). All testing runs in GitHub Actions on free standard runners. No testing is done on the owner's laptop. CI uses the built-in fake model only — no API key is ever present in CI.

## Test matrix

| What | Where | How |
| --- | --- | --- |
| Unit tests (action loop, model adapter, prompt-injection guards, key store, session detection) | ubuntu-latest, windows-latest, macos-15-intel | vitest, fake model + fake driver, no display needed |
| Linux X11 app smoke test | ubuntu-latest | Xvfb virtual display, real Electron window, `OZERFLY_SMOKE` mode, fake model |
| Windows app smoke test | windows-latest | real Electron window on the runner's GUI session, fake model |
| macOS app smoke test | macos-15-intel | real Electron window on the runner's GUI session, fake model |
| Packaging (AppImage / NSIS / DMG+zip) | per-OS standard runners | electron-builder dry build on every push |
| Static security scanning | ubuntu-latest | CodeQL (JavaScript) |

## Passed in CI

Release run 50032262683 (tag `v0.1.0`):

| Check | Linux | Windows | macOS (Intel, macos-15-intel) |
| --- | --- | --- | --- |
| Unit tests (55) | pass | pass | pass |
| App smoke test (window opens, fake model) | pass (Xvfb) | pass | pass |
| Installer builds | pass (AppImage) | pass (NSIS `Setup.exe`) | pass (DMG + zip) |
| CodeQL | pass | — | — |

PR CI run 50030652304 (same commit, pre-merge): Linux, Windows and CodeQL passed; the two macOS (Intel) jobs waited in the queue and were reported as failed at 15m ("not acquired by Runner") — runner availability is intermittent.

Local verification on this machine (Linux x64): all 55 unit tests pass on vitest 4.1.11; `electron-builder --linux AppImage` produced `Ozerfly-0.1.0.AppImage`.

## Failed in CI

- **macOS runner acquisition is intermittent.** GitHub returned "The job was not acquired by Runner of type hosted even after multiple attempts" after ~15 minutes in runs 49766547974, 49773294561, 49785954898, 49821344685, 49834988242, 49869291004 and 50030652304 (macos-13, macos-15 and macos-15-intel), including one retry after a 30-minute wait. The `v0.1.0` release run did acquire the Intel runner and built the Mac DMG+zip. Apple-chip runners (macos-15 / macos-13) were never acquired, so there is no Apple-chip build yet; the Intel build is labelled experimental and untested on Apple-chip Macs. macOS (Intel) jobs are required checks again after passing in the release run.

## Cannot be tested in CI (and what we do instead)

| Gap | Why | Mitigation |
| --- | --- | --- |
| Real mouse/keyboard control of a real desktop | Runners have no meaningful desktop to control; fake driver is used | nut-js actions are schema-validated and unit-tested at the boundary; real-machine verification pending |
| Vision quality of real models | No API key in CI by design | Fake model scripts mirror the real wire format; adapter contract is unit-tested; vision rejection errors are detected and surfaced |
| Wayland behaviour | Basic Wayland support not built yet; needs a headless compositor test once it exists | Wayland is detected and refused with a clear message; detection is unit-tested |
| Installer double-click experience (SmartScreen, Gatekeeper, AppImage permissions) | Needs real machines | Builds + checksums verified in CI; platforms marked experimental |
| Multi-monitor, HiDPI, unusual screen sizes | Runner displays are uniform | Coordinates are clamped to the captured display size; clamp is unit-tested |
| Global hotkey conflicts on real desktops | Runner-specific | Hotkey is registered only while a task runs |
| Signing/notarisation | No certificates (blocked, see BLOCKED.md) | Checksums published with every release |

## Experimental label rule

Any platform or feature not verified on a real machine keeps the **experimental** label in the README, no matter how green CI is. Today that is: **all platforms** — Linux X11 (CI-verified on a virtual display, pending a real-desktop check), Windows and macOS. The README states: "Early release: tested in CI, not yet verified on real machines."
