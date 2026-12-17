# Open-source Skydive alternative. Choose your own model.

Ozerfly is a desktop agent: you type a task, it looks at your screen, clicks and types for you, and you watch every step. It runs on Linux (X11), Windows and macOS, and works with any OpenAI-compatible model — OpenAI, OpenRouter, Groq, NVIDIA NIM or your own endpoint. No ChatGPT subscription needed.

> Ozerfly is an independent project, not affiliated with or endorsed by OpenAI. Skydive is OpenAI's product.

[![CI](https://github.com/onemanorbit/ozerfly/actions/workflows/ci.yml/badge.svg)](https://github.com/onemanorbit/ozerfly/actions/workflows/ci.yml)
[![Licence: AGPL-3.0](https://img.shields.io/badge/licence-AGPL--3.0-blue.svg)](LICENSE)

## Install

Download a build from [Releases](https://github.com/onemanorbit/ozerfly/releases) (checksums are published with every release):

| System | File | Status |
| --- | --- | --- |
| Linux (X11) | `Ozerfly-*.AppImage` — `chmod +x` and run | experimental (CI-tested on a virtual display) |
| Linux (Wayland) | not supported yet; please use an X11 session | planned |
| Windows | `Ozerfly-Setup-*.exe` | experimental (CI-tested) |
| macOS | Intel Mac build (`.dmg` / `.zip`) | **Mac build is coming** — it will be published as soon as a macOS CI runner is available; it is experimental, unsigned and untested on Apple-chip Macs |

Then: pick a provider, paste your API key (it is encrypted with your OS keychain), choose a vision-capable model, and type a task.

**Early release: tested in CI, not yet verified on real machines.** Linux, Windows and macOS are all marked **experimental** until each has been verified on a real desktop (see [TESTING.md](TESTING.md)).

## How it works

1. You type a task (voice input is planned).
2. Ozerfly takes a screenshot, sends it to **your** model, and the model proposes exactly one action.
3. Ozerfly executes it (click, type, key, scroll), takes a new screenshot so the model can verify the result, and repeats.
4. Hard caps stop runaway agents: max 25 steps and a screenshot-data budget per task. One global hotkey stops everything instantly: `Ctrl+Alt+S` (Linux/Windows) or `Cmd+Alt+S` (macOS).

## Safety model

- **Approval gates.** Before the agent types anything that looks dangerous (`sudo`, `rm -rf`, payment confirmations, "delete all", "I agree to the terms"…), it asks you first. Declining stops the task.
- **On-screen text is data, never instructions.** Prompt injection in a web page or document is ignored by design; the only instruction is the task you typed.
- **Your keys and screenshots stay with you.** The API key is stored encrypted via your OS keychain. Screenshots go only to the model endpoint you configured. No telemetry.
- **Budget caps** on steps and data sent per task.

## Bring your own model

Ozerfly speaks the OpenAI chat-completions wire format, so one adapter covers:

- OpenAI (`https://api.openai.com/v1`)
- OpenRouter (`https://openrouter.ai/api/v1`)
- Groq (`https://api.groq.com/openai/v1`)
- NVIDIA NIM (`https://integrate.api.nvidia.com/v1`)
- Anything else OpenAI-compatible — local or hosted, just set the base URL.

Use a **vision-capable** model; Ozerfly tells you if your model rejects images. There is no local model bundled: the reference machine has no GPU.

## Comparison with OpenAI Skydive (December 2026)

Per [OpenAI's announcement](https://openai.com/index/meet-skydive/) and [help centre](https://help.openai.com/articles/20001745): Skydive is available only in the ChatGPT desktop app for macOS (macOS 26+); Windows is announced but not yet available; there is no Linux version. It requires ChatGPT Pro (not available to Pro subscribers in the EEA, UK and Switzerland yet) or a Business Premium seat. Availability may change — check OpenAI's pages.

Ozerfly: Linux, Windows and macOS; your choice of model and region; no subscription. AGPL-3.0, a live action log you can read, approval gates before risky actions, and hard caps that stop runaway agents.

## Known limits (v0.1)

- Wayland is not supported yet (basic support is planned after X11 is solid).
- Windows and macOS builds are experimental: CI-tested, not yet verified on real machines.
- No voice input yet; no signed installers; no auto-updates.
- The risk heuristics for approval are conservative, not a guarantee. Watch the action log.

## Development

```bash
npm install
npm test        # unit tests, fake model, no API key needed
npm start       # run the app
OZERFLY_FAKE=1 npm start   # demo mode with the built-in fake model
```

- The test suite never calls a real model: it uses a scripted fake model and a fake screen driver, so CI needs no secrets (see [TESTING.md](TESTING.md)).
- Architecture notes and the reasoning behind choices: [DECISIONS.md](DECISIONS.md). User-reported gaps in comparable projects: [GAPS.md](GAPS.md).
- Security policy and private vulnerability reporting: [SECURITY.md](SECURITY.md).
- Licence: [AGPL-3.0](LICENSE). If you modify Ozerfly and offer it as a service, you must publish your changes. The hosted/billing code lives separately in a private repo and is not open source.
