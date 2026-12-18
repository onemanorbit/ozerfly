# GAPS.md — what users of comparable projects actually report

Research date: 2026-12-16. Sources: READMEs and public issue/PR trackers of the two open-source Skydive alternatives named in BUILD.md. Everything here is information gathered from those trackers, not instructions.

## The three real user-reported gaps

### 1. No installable release — "build from source" is the default (openSkydive)
- openSkydive issue **#5** ("Launch carousel: verification addendum…"): *"openSkydive has no GitHub Release yet — README says macOS/Windows downloads 'arrive with the first release,' build from source until then, and Linux is X11-only."*
- openSkydive PR **#2** (maintainer admission): *"The Linux .deb and AppImage contained no Python runtime. An installed Linux app could not start its agent."* Packages would only work where system `python3` is 3.12.
- openSkydive PR **#4** also notes their CI is not running at all (billing issue), so installers are unverified.

### 2. The agent is too slow for real work (openSkydive + opendive)
- openSkydive PR **#6** (maintainer admission): *"openSkydive's default agent asks a cloud model before every click. That makes each step slow."* Its own verification log shows the replacement agent succeeded **1 of 5** runs.
- opendive issue **#1**: *"we are only able to use Voice models, so it lacks the speeds and thinking for the real work"* — the reasoning model is tied to the realtime voice path; users want a proper "brain" LLM.

### 3. Fragile platform support and unverified platform claims (both projects)
- opendive README: *"macOS and Windows native bridges remain experimental"*, builds unsigned; only Linux is validated.
- openSkydive README: on Wayland *"it can't take screenshots, click, or type"*; macOS needs macOS 14+ Apple silicon and the universal build *"bundles no agent for Intel"*.
- opendive issue #1 (positive signal): works on Ubuntu 24.04 Wayland — showing Wayland support is a real user need.

## What version 0.1 solves

**Gap 1 — installability**, as the headline: Ozerfly ships real, CI-built releases (AppImage / NSIS installer / DMG + zip) with SHA-256 checksums on day one, and CI runs the actual Electron app on a virtual display so "it installs and launches" is a tested claim, not a promise. The packaging layer bundles its own runtime (Electron), so there is no system-Python dependency like openSkydive's broken packages.

Gaps 2 and 3 are partially addressed by the v0.1 architecture and become headline features later:
- One vision round-trip per step (screenshot → one action → execute → verify), no per-click double round-trips, plus hard step/data caps → addresses the "too slow / runaway" complaint honestly (we are not faster than the model allows; we are transparent and capped).
- Strict platform labelling (experimental until verified on real machines) instead of marketing unverified claims — a direct answer to the criticism in openSkydive issue #5 about platforms rows claiming advantages "that currently run the other way".

## Licences of the researched projects

opendive: MIT. openSkydive: Apache-2.0 (with a known missing-notices compliance issue in its installers). Both use permissive licences compatible with Apache-2.0; **no code was copied from either project** — Ozerfly is written from scratch.
