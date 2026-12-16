# LAUNCH.md — DRAFTS ONLY, NEVER POSTED

These are optional drafts for the owner. Nothing in this file has been or will be posted anywhere by the agent.

## Product Hunt (draft)

**Name:** Ozerfly
**Tagline:** Open-source Skydive alternative. Choose your own model.
**Description:** Ozerfly is a desktop agent for Linux, Windows and macOS: type a task, watch it click and type for you. Bring any OpenAI-compatible model (OpenAI, OpenRouter, Groq, NVIDIA NIM or your own endpoint) — your API key stays in your OS keychain. Approval gates for risky actions, hard step caps, and a live action log. AGPL-3.0.

## Hacker News — Show HN (draft)

**Title:** Show HN: Ozerfly – open-source Skydive alternative, bring your own model
**Text:** Hi HN, I built Ozerfly: a desktop agent (Linux X11, Windows, macOS) that takes a screenshot, asks your model for exactly one action, executes it, and verifies with the next screenshot — with hard caps and approval gates before anything risky. It works with any OpenAI-compatible endpoint, keeps your key in the OS keychain, and treats on-screen text as data, never instructions (prompt-injection tests are in CI). AGPL-3.0. It exists because Skydive is macOS-only and tied to ChatGPT Pro/Business Premium (and EEA/UK/CH Pro users are left out for now). Honest limits: no Wayland yet, unsigned installers, risky-action heuristics are not a guarantee. Repo: https://github.com/onemanorbit/ozerfly

## DEV.to article (draft outline)

1. Why another "Operator clone"? The real gaps users report (no installable releases, slow per-click round-trips, unverified platform claims) — with references.
2. Architecture: screenshot → one action → execute → verify; caps as a first-class feature.
3. Treating the screen as data: prompt-injection defence in practice.
4. Bring-your-own-model in 80 lines of wire-compatible code.
5. Testing a desktop agent without a desktop: Xvfb, fake models, what CI cannot prove.

## X (draft)

Open-source Skydive alternative: type a task, watch the agent click and type — on Linux, Windows and macOS. Your model, your key, your machine. AGPL-3.0. github.com/onemanorbit/ozerfly
