// The core action loop: screenshot -> model decides one action -> execute ->
// verify (next screenshot) -> repeat, with hard caps on steps and data sent.

import { assessRisk } from "./prompts.js";

export const DEFAULT_CAPS = {
  maxSteps: 25,
  maxImageBytes: 40 * 1024 * 1024, // ~40 MiB of screenshots per task
};

export function createLoopState() {
  return { stopped: false };
}

export async function runTask({
  model,
  driver,
  task,
  systemPrompt,
  logger = () => {},
  caps = DEFAULT_CAPS,
  shouldStop = () => false,
  approval = null,
  confirmAll = false,
  signal = null,
  fetchImpl,
}) {
  const limits = { ...DEFAULT_CAPS, ...caps };
  const history = [];
  let imageBytes = 0;

  // Stop is honoured immediately: an in-flight model request is cancelled
  // through `signal`, and any action that has not executed yet is dropped.
  const stopped = () => Boolean(signal?.aborted) || shouldStop();

  if (!task || !task.trim()) {
    return { status: "error", error: "empty task", steps: 0 };
  }
  logger({ level: "info", message: `Task: ${task.trim()}` });

  for (let step = 1; step <= limits.maxSteps; step++) {
    if (stopped()) {
      logger({ level: "warn", message: "Stopped by user." });
      return { status: "stopped", steps: step - 1 };
    }

    const stepStarted = Date.now();

    let imageBase64 = null;
    let screenSize;
    try {
      const shot = await driver.screenshot();
      imageBase64 = shot.base64;
      screenSize = shot.size;
      imageBytes += Buffer.byteLength(imageBase64, "base64");
    } catch (err) {
      logger({ level: "error", message: `Screenshot failed: ${err.message}` });
      return { status: "error", error: `screenshot failed: ${err.message}`, steps: step - 1 };
    }

    if (imageBytes > limits.maxImageBytes) {
      logger({ level: "error", message: "Screenshot data cap reached; stopping to protect your budget." });
      return { status: "capped", reason: "image budget", steps: step - 1 };
    }

    let raw;
    try {
      raw = await model.decide({ task: task.trim(), imageBase64, history, signal });
    } catch (err) {
      if (stopped()) {
        logger({ level: "warn", message: "Stopped by user." });
        return { status: "stopped", steps: step - 1 };
      }
      const hint = err.visionUnsupported
        ? " (this model may not accept images; pick a vision-capable model)"
        : "";
      logger({ level: "error", message: `Model call failed: ${err.message}${hint}` });
      return { status: "error", error: err.message + hint, steps: step - 1 };
    }

    // eslint-disable-next-line no-await-in-loop
    const action = model.normalize(raw, screenSize);
    const stepDurationMs = Date.now() - stepStarted;
    logger({ level: "info", message: `Step ${step}: ${describe(action)} (${(stepDurationMs / 1000).toFixed(1)}s)` });

    if (action.type === "done") {
      logger({ level: "success", message: `Done: ${action.note} (${((Date.now() - stepStarted) / 1000).toFixed(1)}s)` });
      return { status: "done", steps: step, note: action.note };
    }
    if (action.type === "fail") {
      logger({ level: "error", message: `Agent gave up: ${action.reason}` });
      return { status: "failed", steps: step, reason: action.reason };
    }

    if (action.type === "wait") {
      logger({ level: "info", message: `Waiting ${action.amount}s...` });
      // eslint-disable-next-line no-await-in-loop
      const interrupted = await sleep(action.amount * 1000, signal);
      if (interrupted || stopped()) {
        logger({ level: "warn", message: "Stopped by user." });
        return { status: "stopped", steps: step - 1 };
      }
      history.push(action);
      // eslint-disable-next-line no-continue
      continue;
    }
    const risk = assessRisk(action, { confirmAll });
    if (risk.needsApproval && approval) {
      logger({ level: "warn", message: `Approval needed: ${risk.reason}` });
      const ok = await approval(action, risk.reason, signal);
      if (stopped()) {
        logger({ level: "warn", message: "Stopped by user." });
        return { status: "stopped", steps: step - 1 };
      }
      if (!ok) {
        logger({ level: "warn", message: "You declined. Task stopped." });
        return { status: "blocked", steps: step - 1 };
      }
    }

    // The action has been approved (or does not need approval) but has NOT
    // executed yet. If Stop arrived in the meantime, drop it.
    if (stopped()) {
      logger({ level: "warn", message: "Stopped by user before the action executed." });
      return { status: "stopped", steps: step - 1 };
    }

    try {
      // eslint-disable-next-line no-await-in-loop
      await driver.execute(action);
    } catch (err) {
      logger({ level: "error", message: `Action failed: ${err.message}` });
      history.push({ ...action, note: `failed: ${err.message}` });
      // eslint-disable-next-line no-continue
      continue;
    }
    history.push(action);
  }

  logger({ level: "error", message: `Step cap (${limits.maxSteps}) reached; stopping to protect your budget.` });
  return { status: "capped", reason: "steps", steps: limits.maxSteps };
}

export function describe(action) {
  switch (action.type) {
    case "click":
    case "double_click":
    case "right_click":
      return `${action.type} at (${action.x}, ${action.y})${action.note ? ` — ${action.note}` : ""}`;
    case "type":
      return `type ${action.text.length} chars${action.note ? ` — ${action.note}` : ""}`;
    case "key":
      return `press ${action.key}`;
    case "scroll":
      return `scroll ${action.direction} x${action.amount}`;
    case "wait":
      return `wait ${action.amount}s`;
    default:
      return action.type;
  }
}

// Sleep that resolves early (true) if `signal` aborts while waiting.
function sleep(ms, signal = null) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(true);
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(false);
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      resolve(true);
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
