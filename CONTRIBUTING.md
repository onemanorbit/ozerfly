# Contributing to Ozerfly

Thanks for wanting to help! Ozerfly is an open-source Skydive alternative (Apache-2.0): a desktop agent where you type a task, it looks at your screen, clicks and types for you, and asks your approval before every action by default.

## Ground rules

- Be respectful and follow the [Contributor Covenant](CODE_OF_CONDUCT.md).
- **No secrets.** Never commit API keys, tokens, or passwords. CI runs with the built-in fake model only — no real model calls and no API keys are ever present in CI.
- One change per pull request. Keep PRs small and focused.
- Match the surrounding code style: same formatting, imports, and conventions as the files you edit.

## How to contribute

1. Fork the repo on GitHub.
2. Clone your fork: `git clone https://github.com/YOUR-USER/ozerfly.git`
3. Create a branch: `git checkout -b your-change-name`
4. Install dependencies: `npm install`
5. Make your change.
6. Run the tests: `npm test` (fake model, no display, no API key needed).
7. If your change is user-facing, update the docs (`README.md`, `docs/index.html` as needed).
8. Push to your fork and open a pull request against `main` on `onemanorbit/ozerfly`.

## What CI checks

Every PR runs on GitHub Actions. All required checks must pass before a PR can be merged:

- `test (ubuntu-latest)`, `test (windows-latest)`, `test (macos-15-intel)` — unit tests with the fake model and fake driver
- `package dry-run (ubuntu-latest / windows-latest / macos-15-intel)` — builds the AppImage, Setup exe, or DMG + zip
- `e2e (packaged app + keychain)` — runs the packaged app on a virtual X11 display with a real OS keychain (dbus + gnome-keyring), a window manager, and a local mock model server: saves a key through the UI, runs a task, clicks Approve, and asserts the typed text and Enter key arrive in another window. Linux only, CI only — it never runs on a real display.
- `code scanning (CodeQL)` — static security analysis

## Review and becoming a maintainer

A maintainer reviews each PR and may ask for changes. Please respond to review comments on your PR.

Trusted contributors who submit several well-reviewed PRs can ask a current maintainer about push access. Maintainers are added by the repository admin (@onemanorbit).

## License

Ozerfly is Apache-2.0. By contributing, you agree your contributions are licensed under Apache-2.0.
