# Open-source Skydive alternative. Choose your own model.

**English** | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [Español](README.es.md)

![How Ozerfly works (illustration)](docs/ozerfly-how-it-works.gif)

Ozerfly is a desktop agent: you type a task, it looks at your screen, clicks and types for you, acts without asking and pauses for sensitive actions like sending, deleting or paying. It runs on Linux (X11), Windows and macOS, and works with any OpenAI-compatible model — OpenAI, OpenRouter, Groq, NVIDIA NIM or your own endpoint. No ChatGPT subscription needed.

> Ozerfly is an independent project, not affiliated with or endorsed by OpenAI. Skydive is OpenAI's product.

[![CI](https://github.com/onemanorbit/ozerfly/actions/workflows/ci.yml/badge.svg)](https://github.com/onemanorbit/ozerfly/actions/workflows/ci.yml)
[![Licence: Apache-2.0](https://img.shields.io/badge/licence-Apache--2.0-blue.svg)](LICENSE)

## Install

Download a build from [Releases](https://github.com/onemanorbit/ozerfly/releases) (checksums are published with every release):

| System | File | Status |
| --- | --- | --- |
| Linux (X11) | `Ozerfly-*.AppImage` — `chmod +x` and run | experimental (CI-tested on an X11 virtual display, including real screenshot/input tests) |
| Linux (Wayland) | not supported yet; please use an X11 session | planned |
| Windows | `Ozerfly-Setup-*.exe` | experimental (CI-tested, including real input tests) |
| macOS | Intel Mac build (`Ozerfly-*.dmg` / `Ozerfly-*.zip`) | experimental (built in CI, unsigned, untested on Apple-chip Macs); Apple-chip build coming |

Installer names contain no spaces, and `checksums.txt` lists exactly the published file names with their SHA-256 hashes.

Then: pick a provider, paste your API key (it is encrypted with your OS keychain), choose a vision-capable model, and type a task.

**Early release: tested in CI, not yet verified on real machines.** Linux, Windows and macOS are all marked **experimental** until each has been verified on a real desktop (see [TESTING.md](TESTING.md)).

## How it works

1. You type a task — or press the mic button (or `Ctrl+Alt+V`) and say it; recording stops by itself after about 1.5 seconds of silence, and the speech is transcribed **locally** with Whisper, so the audio never leaves your machine.
2. Ozerfly hides its own window, takes a screenshot, sends it to **your** model, and the model proposes exactly one action.
3. Ozerfly acts without asking, pausing for your click approval when an action is sensitive — typing that looks dangerous, or a click or key the model marks as sending a message, deleting, buying/paying, submitting a form, installing or running a command. A setting turns on approval for every click, key press and typing. Then it executes the action (click, type, key, scroll), takes a new screenshot so the model can verify the result, and repeats. If the provider is temporarily unavailable (503/5xx), Ozerfly retries twice with a short backoff before telling you in plain words; a retired model (410) asks you to pick another model.
4. Hard caps stop runaway agents: max 25 steps and a screenshot-data budget per task. One global hotkey stops everything instantly at any time: `Ctrl+Alt+S` (Linux/Windows) or `Cmd+Alt+S` (macOS); “Press Ctrl+Alt+S to stop” is shown while a task runs.

## Voice control (local, private)

- **Push-to-talk.** Press the mic button or `Ctrl+Alt+V` and say your task; recording stops by itself after about 1.5 seconds of silence (30 seconds maximum), or press again to stop early. The transcript lands in the task box and runs immediately — or waits for your review if you switch on "Review the transcript first".
- **Local Whisper.** Speech is transcribed on your own machine with Whisper (tiny English by default, base selectable). The model (~75 MB) is downloaded once from Hugging Face and cached on disk, so voice keeps working offline. No audio is ever sent anywhere.
- **Spoken replies.** Short status lines ("Listening", "Running", "Approval needed") are read out with the system speech engine; switch them off in the settings.
- **Voice never approves.** Voice is only for giving tasks. Approvals always need a click, so speech can never accept a sensitive action.
- **Screenshots are smaller.** They are downscaled to JPEG (longest side 1280 px) before they reach the model, and each step logs how long it took.


## Safety model

- **Approval gates.** Ozerfly acts without asking; it pauses for a click on **sensitive actions** like sending, deleting or paying: typing that looks dangerous (`sudo`, `rm -rf`, payment confirmations, "delete all", "I agree to the terms"…), any click or key the model marks as sending a message, deleting, buying/paying, submitting a form, installing or running a command, and clicks or key presses whose note mentions send, delete, remove, buy, pay, checkout, submit, install or confirm (so Enter to send pauses for a click). Declining stops the task. A setting turns on approval for **every** click, key press and typing. Voice can never approve.
- **Its own window stays out of the way.** Ozerfly hides itself while it captures the screen and acts, so input does not land on Ozerfly, and shows itself again to ask for approval or when the task ends.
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

| | Ozerfly | OpenAI Skydive |
| --- | --- | --- |
| Price | Free and open source; you pay only your chosen model provider. An optional Pro tier is planned at $29/month for hosted extras — the desktop app stays free. | Included with ChatGPT Pro 100/200/500 ($100/$200/$500 per month) or a ChatGPT Business Premium seat; shares your plan's usage allowance, with extra usage in credits. Not available to Pro subscribers in the EEA, UK and Switzerland yet. |
| Platforms | Linux (X11), Windows and macOS (Windows and macOS builds are experimental; Intel Mac build only so far). | ChatGPT desktop app on macOS 26+ and Windows (Windows available since December 18, 2026); no Linux version. |
| Open source | Yes — Apache-2.0. | No — a feature of the proprietary ChatGPT desktop app. |
| Local voice | Yes — Whisper transcribes speech on your machine; the audio never leaves the computer. | No — your voice is streamed to the model as live audio. |
| Bring your own model | Yes — any OpenAI-compatible vision model or endpoint (OpenAI, OpenRouter, Groq, NVIDIA NIM, custom). | No — runs on OpenAI's GPT-6 family models. |
| What the model sees | Screenshots, one step at a time, downscaled to JPEG. | A live video stream of the entire desktop, continuously. |

Sources: [OpenAI's Skydive announcement](https://openai.com/index/meet-skydive/) (December 14, 2026; updated December 18, 2026 for Windows), [Using Skydive on Mac and Windows](https://help.openai.com/articles/20001745), and [About ChatGPT Pro tiers](https://help.openai.com/en/articles/9793128-about-chatgpt-pro-tiers). Skydive availability and pricing belong to OpenAI and may change — check OpenAI's pages. Ozerfly details come from this repository; Pro is planned.

Ozerfly: Linux, Windows and macOS; your choice of model and region; no subscription. Apache-2.0, an action log you can read, acts without asking and pauses for sensitive actions like sending, deleting or paying, and hard caps that stop runaway agents.

## Ozerfly Pro (planned) — waitlist

Ozerfly is and stays free and open source (Apache-2.0). A paid **Pro** tier is *planned* (target: $29/month or $290/year) for hosted conveniences; the desktop app itself remains free. Pro unlocks when 50 people join the waitlist.

**[Join the Pro waitlist](https://tally.so/r/jeMoq9)** — the form (hosted by Tally) asks only for your email address. We use it only to tell you when Pro becomes available: no marketing mail, no sharing, and you can ask for your address to be deleted at any time.

## Known limits (v0.2.2)

- Wayland is not supported yet (basic support is planned after X11 is solid).
- Windows and macOS builds are experimental: CI-tested, not yet verified on real machines. macOS builds are Intel only for now.
- Voice input works in English only so far, and the Whisper model has to be downloaded (~75 MB) before the first use. No signed installers; no auto-updates.
- The sensitive-action detection (model flag, risky typing patterns and click/key-note keywords) is conservative, not a guarantee. Watch the action log.
- Changing provider or model reuses the saved API key (leave the key field empty to keep it). Provider errors are retried twice for 5xx/503; a 410 asks you to choose another model.

## Development

```bash
npm install
npm test        # unit tests, fake model, no API key needed
npm start       # run the app
OZERFLY_FAKE=1 npm start   # demo mode with the built-in fake model
npm run test:real          # real screenshot + real mouse/keyboard test (needs a display)
```

- Unit tests never call a real model and use a scripted fake model/fake driver, so they need no secrets or display. The real-driver test (`tests/real/harness.js`) uses the actual screenshot and input driver; CI runs it on a virtual X11 display (at scale 1 and HiDPI scale 2) and on Windows (see [TESTING.md](TESTING.md)).
- The voice test (`tests/voice.whisper.test.js`) transcribes a spoken WAV file with the real Whisper model; CI renders the audio with espeak-ng and runs it on Linux.
- The end-to-end test (`tests/e2e/e2e.js` + `tests/e2e/run-ci.sh`) runs the **packaged app** on a virtual display with a real OS keychain (dbus + gnome-keyring), a window manager and a local mock model server: it saves a key through the UI, restarts the app to check provider/model restore, changes the model without re-entering the key, runs a task, clicks Approve for a sensitive step, and asserts the text and Enter key arrive in another window. It runs in CI only (it must never run on a real display).
- The demo GIF workflow (`.github/workflows/demo-gif.yml`) is manual and uses the real NVIDIA model to record the app completing a task on a virtual display.
- Architecture notes and the reasoning behind choices: [DECISIONS.md](DECISIONS.md). User-reported gaps in comparable projects: [GAPS.md](GAPS.md).
- Security policy and private vulnerability reporting: [SECURITY.md](SECURITY.md).
- Licence: [Apache-2.0](LICENSE).
