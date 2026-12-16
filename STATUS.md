# STATUS.md — session state at stop (2026-12-16)

## Exact point where work stopped

- Branch: `fix/ci-test-bugs-docs` (open as **PR #8** to `main`, https://github.com/onemanorbit/ozerfly/pull/8). Everything below is committed and pushed to this branch. **PR #8 is NOT merged. No release was tagged or published. No CI runs are being watched.**

## What is done

- **Product code (v0.1.0, complete):** Electron desktop agent — screenshot → model decides one action → execute → verify loop with hard caps (25 steps, ~40 MiB screenshots/task), global stop hotkey (`Ctrl/Cmd+Alt+S`), approval gates for risky typing, on-screen text treated as data (prompt-injection defences, tested), OpenAI-compatible provider adapter (OpenAI/OpenRouter/Groq/NVIDIA/custom presets) with vision, keys encrypted via OS keychain (safeStorage), Wayland detected and refused with a clear message, fake model (`OZERFLY_FAKE=1`) for demos/CI.
- **Tests:** 55 unit tests, all passing locally on vitest 4.1.11; green in CI on **ubuntu-latest and windows-latest** (unit + Xvfb smoke + package dry-run) and **CodeQL**.
- **Security:** every critical/high Dependabot alert fixed (electron 42.11.16, vitest 4.1.11, electron-builder 26.15.0, tar override 8.0.2); remaining 21 moderates documented in SECURITY.md (none dismissed). Secret scanning, push protection, Dependabot, CodeQL enabled. Branch protection on `main`: PRs only, all checks required, admins enforced.
- **Infra/docs:** repo created (`onemanorbit/ozerfly`, public, AGPL-3.0); topics set; GitHub Pages live (https://onemanorbit.github.io/ozerfly/, SEO'd, in `docs/`); README/BUILD/GAPS/DECISIONS/TESTING/SECURITY/BLOCKED/LAUNCH( drafts)/CLA draft complete; CI + release workflows with SHA-pinned Actions and Dependabot (pin strategy); electron-builder packaging verified locally (AppImage built successfully; NSIS/DMG built in CI dry-runs).
- **Not started:** demo GIF, voice, saved tasks, MCP server, Claude/Gemini native providers.

## What is left

1. **Merge PR #8** (all non-macOS checks are green; macOS checks are red only because GitHub never assigned a macOS runner — see below). Suggested: `gh pr merge 8 --squash --repo onemanorbit/ozerfly`
2. **Publish the first release:** `git tag v0.1.0 && git push origin v0.1.0`. The release workflow builds the AppImage + NSIS exe and (if a macOS runner is assigned) the Intel Mac DMG/zip, verifies checksums cover every installer, and publishes the release with `checksums.txt`. Per the owner's branching rules: if the macOS job again gets no runner within 30 minutes, the Linux+Windows release still publishes (the release job is gated on *failures*, not cancellations); if any build genuinely *fails*, nothing is released.
3. **macOS problem:** Apple-chip (`macos-13`, `macos-15`) **and** Intel (`macos-15-intel`) jobs were cancelled ~5 times with "The job was not acquired by Runner of type hosted even after multiple attempts" (runs 49766547974, 49773294561, 49785954898, 49821344685, 49834988242 — the last included one retry after a 30-minute wait). It is a GitHub-side capacity/acquisition issue, not a code or build failure. Current workflows use `macos-15-intel` only. README and release notes already label the Mac build as Intel, experimental, unsigned, untested on Apple-chip Macs, with an Apple-chip build coming.
4. **After the release (BUILD.md priority order):** demo GIF (blocked — see BLOCKED.md #1/#2), voice (push-to-talk, local Whisper or BYO endpoint), saved tasks, MCP server, Claude/Gemini native providers.
5. **Also pending:** Pro waitlist issue + README/website links (Tally form https://tally.so/r/jeMoq9 + pinned GitHub issue; BUILD.md has the full spec) — to be done after the release; 21 moderate Dependabot alerts monitored (documented in SECURITY.md).

## Next command to run

```bash
gh pr merge 8 --squash --repo onemanorbit/ozerfly   # merge PR #8 (all green except macOS runner starvation)
git checkout main && git pull
git tag v0.1.0 && git push origin v0.1.0            # triggers the release build + GitHub Release
gh run watch --repo onemanorbit/ozerfly $(gh run list --repo onemanorbit/ozerfly --workflow Release --limit 1 --json databaseId --jq '.[0].databaseId')
```

If the release run shows macOS cancelled with "not acquired by Runner": per the owner's instruction, Linux+Windows still release; retry macOS once with `gh run rerun <run-id> --failed` after 30 minutes, otherwise record it in BLOCKED.md and move on to the post-release work.

## Known limits / honesty notes

- All platforms remain labelled **experimental** ("Early release: tested in CI, not yet verified on real machines") — no real-machine verification has happened.
- npm package `ozerfly` is named but not published (needs owner's npm account — BLOCKED.md #4).
- No secrets were committed: no API keys exist in the repo; CI uses the fake model only; the NVIDIA key (if it exists) was never found nor needed.
