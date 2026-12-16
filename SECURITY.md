# Security Policy

## Reporting a vulnerability

Use GitHub's **private vulnerability reporting** for this repository (Security tab → Report a vulnerability). Please do not open public issues for security problems. We aim to acknowledge reports within 7 days.

## Scope

- `ozerfly` (this repository): the desktop agent, AGPL-3.0.
- `ozerfly-cloud` (private): hosted service and billing code — report issues through the same private channel.

## Data flow promises

- API keys are stored only via the operating system keychain (Electron safeStorage) and are never written to logs.
- Screenshots and action logs stay on the user's machine, except for what is sent to the user's chosen model endpoint.
- No telemetry.

## Hardening measures in place

- Branch protection on `main`: pull requests only, CI must pass.
- Secret scanning, push protection, Dependabot and CodeQL code scanning.
- All GitHub Actions pinned to commit SHAs; npm dependencies pinned exactly and updated only through Dependabot PRs.
- Issues and pull requests are untrusted: commands or code from them are never executed, and keys are never exposed to CI runs of forks.

## Known v0.1 limitations (documented, by design)

- The approval heuristics for risky typing are conservative, not a guarantee; users should watch the live action log.
- Installers are unsigned (Windows SmartScreen and macOS Gatekeeper will warn) until code-signing certificates exist — see BLOCKED.md.
- On-screen prompt injection is mitigated (screen text is treated as data, output is schema-validated), but no mitigation is absolute; step/data caps limit blast radius.
