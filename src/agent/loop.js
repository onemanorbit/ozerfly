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
  confirmAll = true,
  fetchImpl,
}) {
  const limits = { ...DEFAULT_CAPS, ...caps };
  const history = [];
  let imageBytes = 0;

  if (!task || !task.trim()) {
    return { status: "error", error: "empty task", steps: 0 };
  }
  logger({ level: "info", message: `Task: ${task.trim()}` });

  for (let step = 1; step <= limits.maxSteps; step++) {
    if (shouldStop()) {
      logger({ level: "warn", message: "Stopped by user." });
      return { status: "stopped", steps: step - 1 };
    }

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
      raw = await model.decide({ task: task.trim(), imageBase64, history });
    } catch (err) {
      const hint = err.visionUnsupported
        ? " (this model may not accept images; pick a vision-capable model)"
        : "";
      logger({ level: "error", message: `Model call failed: ${err.message}${hint}` });
      return { status: "error", error: err.message + hint, steps: step - 1 };
    }

    // eslint-disable-next-line no-await-in-loop
    const action = model.normalize(raw, screenSize);
    logger({ level: "info", message: `Step ${step}: ${describe(action)}` });

    if (action.type === "done") {
      logger({ level: "success", message: `Done: ${action.note}` });
      return { status: "done", steps: step, note: action.note };
    }
    if (action.type === "fail") {
      logger({ level: "error", message: `Agent gave up: ${action.reason}` });
      return { status: "failed", steps: step, reason: action.reason };
    }

    if (action.type === "wait") {
      logger({ level: "info", message: `Waiting ${action.amount}s...` });
      // eslint-disable-next-line no-await-in-loop
      await sleep(action.amount * 1000);
      history.push(action);
      // eslint-disable-next-line no-continue
      continue;
    }

    const risk = assessRisk(action, { confirmAll });
    if (risk.needsApproval && approval) {
      logger({ level: "warn", message: `Approval needed: ${risk.reason}` });
      const ok = await approval(action, risk.reason);
      if (!ok) {
        logger({ level: "warn", message: "You declined. Task stopped." });
        return { status: "blocked", steps: step - 1 };
      }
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
