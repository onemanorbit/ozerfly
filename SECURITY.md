# Security Policy

## Reporting a vulnerability

Use GitHub's **private vulnerability reporting** for this repository (Security tab → Report a vulnerability). Please do not open public issues for security problems. We aim to acknowledge reports within 7 days.

## Scope

- `ozerfly` (this repository): the desktop agent, Apache-2.0.
- `ozerfly-cloud` (private): hosted service and billing code — report issues through the same private channel.

## Data flow promises

- API keys are stored only via the operating system keychain (Electron safeStorage) and are never written to logs.
- Screenshots and action logs stay on the user's machine, except for what is sent to the user's chosen model endpoint.
- No telemetry.

## Hardening measures in place

- Acts without asking by default; pauses for a click on sensitive actions like sending, deleting or paying — risky typed text, any click or key the model marks as sensitive (sending a message, deleting, buying/paying, submitting a form, installing or running a command), and clicks whose note mentions send/delete/remove/buy/pay/checkout/submit/install/confirm. A setting asks before every click, key press and typing. Voice can never approve an action; approvals always require a click.
- Ozerfly hides its own window while it captures the screen and acts, so input cannot be sent into Ozerfly itself.
- Branch protection on `main`: pull requests only, CI must pass (including a real-driver test on Linux/Xvfb and Windows).
- Secret scanning, push protection, Dependabot and CodeQL code scanning.
- All GitHub Actions pinned to commit SHAs; npm dependencies pinned exactly and updated only through Dependabot PRs.
- Issues and pull requests are untrusted: commands or code from them are never executed, and keys are never exposed to CI runs of forks.

## Dependabot alert review (before first release, 2026-12-16)

Every open alert was reviewed. Critical and high alerts were **fixed by upgrading or replacing packages**:

| Package | Severity | Fix |
| --- | --- | --- |
| electron 33.2.0 | high (12 advisories) | Upgraded to 42.11.16 — the 33.x line has no patched release, so staying was not an option |
| vitest 2.1.8 | critical (2) | Upgraded to 4.1.11 (also removed vulnerable tinypool and vite ≤ 6.4.3 from the tree) |
| electron-builder 25.1.8 | high (app-builder-lib, builder-util-runtime) | Upgraded to 26.15.0 |
| tar ≤ 8.0.1 | high | npm override to 8.0.2 — upstream (electron-builder/node-gyp tree) caps tar at ^7.5, which has no patch for this advisory; AppImage/NSIS/DMG builds verified working with the override |

**Remaining open alerts are all moderate and build/test-time only.** None ship in the packaged app except one runtime package:

- `file-type` (moderate, runtime, transitive of `@nut-tree-fork/nut-js`): the fix, 21.3.1, changed the API incompatibly with nut-js 4.2.6. Forcing it would break screen-capture parsing. Accepted at moderate severity; will be fixed when nut-js ships a release using file-type ≥ 21.3.1 (tracked via Dependabot).
- The rest (`jimp`, `glob`, `cacache`, `minimatch`, `semver`, electron-builder internals, vitest internals, …) are used only to build and test, never shipped or executed by end users. Not dismissed — left open and monitored via Dependabot.

## Known v0.2.2 limitations (documented, by design)

- By default Ozerfly acts without asking and only pauses for sensitive actions; the sensitive-action detection (model flag, risky typing patterns, click-note keywords) is conservative, not a guarantee; users should watch the action log. A setting asks before every click, key press and typing.
- Installers are unsigned (Windows SmartScreen and macOS Gatekeeper will warn) until code-signing certificates exist — see BLOCKED.md.
- On-screen prompt injection is mitigated (screen text is treated as data, output is schema-validated), but no mitigation is absolute; step/data caps limit blast radius.
