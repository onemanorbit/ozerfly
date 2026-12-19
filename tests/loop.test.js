import { describe, it, expect } from "vitest";
import { runTask } from "../src/agent/loop.js";
import { createFakeDriver } from "../src/agent/actions.js";
import { createFakeModel, SCRIPT_SUCCESS, SCRIPT_RISKY, SCRIPT_FOREVER_CLICKS } from "../src/agent/fakeModel.js";
import { normalizeAction } from "../src/agent/prompts.js";

const norm = (raw, size) => normalizeAction(raw, size);
const nullLogger = () => {};

describe("action loop", () => {
  it("completes a scripted happy path: screenshot -> click -> type -> key -> done", async () => {
    const driver = createFakeDriver();
    const model = createFakeModel(SCRIPT_SUCCESS, { normalize: norm });
    const logs = [];
    const result = await runTask({
      model,
      driver,
      task: "type hello world in the editor",
      logger: (e) => logs.push(e),
    });
    expect(result.status).toBe("done");
    expect(result.steps).toBe(4);
    expect(driver.calls.filter((c) => c.kind === "execute")).toHaveLength(3);
    // no approval callback was passed, so the loop executes without prompting
    expect(driver.calls.some((c) => c.action?.type === "click")).toBe(true);
    expect(driver.calls.some((c) => c.action?.type === "type")).toBe(true);
    expect(driver.calls.some((c) => c.action?.type === "key")).toBe(true);
    expect(logs.some((l) => l.level === "success")).toBe(true);
  });

  it("sends one screenshot before each model decision", async () => {
    const driver = createFakeDriver();
    const model = createFakeModel(
      [{ note: "click", action: "click", x: 1, y: 1 }, { note: "end", action: "done" }],
      { normalize: norm },
    );
    await runTask({ model, driver, task: "t", logger: nullLogger });
    expect(model.calls).toHaveLength(2);
    expect(model.calls.every((c) => c.imageBytes > 0)).toBe(true);
  });

  it("stops when the user hits the stop flag", async () => {
    const driver = createFakeDriver();
    const model = createFakeModel(SCRIPT_FOREVER_CLICKS(50), { normalize: norm });
    let n = 0;
    const result = await runTask({
      model,
      driver,
      task: "never ends",
      logger: nullLogger,
      shouldStop: () => ++n > 3,
    });
    expect(result.status).toBe("stopped");
  });

  it("caps steps and reports 'capped'", async () => {
    const driver = createFakeDriver();
    const model = createFakeModel(SCRIPT_FOREVER_CLICKS(50), { normalize: norm });
    const result = await runTask({
      model,
      driver,
      task: "never ends",
      logger: nullLogger,
      caps: { maxSteps: 5 },
    });
    expect(result.status).toBe("capped");
    expect(result.steps).toBe(5);
  });

  it("caps the image budget", async () => {
    const driver = createFakeDriver();
    // 1x1 png base64 is tiny; force a tiny cap instead
    const model = createFakeModel(SCRIPT_FOREVER_CLICKS(50), { normalize: norm });
    const result = await runTask({
      model,
      driver,
      task: "never ends",
      logger: nullLogger,
      caps: { maxImageBytes: 1 },
    });
    expect(result.status).toBe("capped");
    expect(result.reason).toBe("image budget");
  });

  it("asks no approval for ordinary actions by default (confirmAll off)", async () => {
    const driver = createFakeDriver();
    const model = createFakeModel(SCRIPT_SUCCESS, { normalize: norm });
    const requested = [];
    const result = await runTask({
      model,
      driver,
      task: "type hello world in the editor",
      logger: nullLogger,
      approval: async (action) => {
        requested.push(action.type);
        return true;
      },
    });
    expect(result.status).toBe("done");
    expect(requested).toEqual([]);
  });

  it("asks approval for every click, key press and typing when the setting is on", async () => {
    const driver = createFakeDriver();
    const model = createFakeModel(SCRIPT_SUCCESS, { normalize: norm });
    const requested = [];
    const result = await runTask({
      model,
      driver,
      task: "type hello world in the editor",
      logger: nullLogger,
      confirmAll: true,
      approval: async (action, reason) => {
        requested.push(action.type);
        return true;
      },
    });
    expect(result.status).toBe("done");
    expect(requested).toEqual(["click", "type", "key"]);
  });

  it("pauses for a sensitive click or key even when confirmAll is off", async () => {
    const sensitiveScript = [
      { note: "send the email", action: "click", x: 100, y: 100 },
      { note: "compose", action: "key", key: "enter", sensitive: true, reason: "submits the form" },
      { note: "done", action: "done", note: "sent" },
    ];
    const driver = createFakeDriver();
    const model = createFakeModel(sensitiveScript, { normalize: norm });
    const requested = [];
    const result = await runTask({
      model,
      driver,
      task: "send the email",
      logger: nullLogger,
      approval: async (action, reason) => {
        requested.push({ type: action.type, reason });
        return true;
      },
    });
    expect(result.status).toBe("done");
    expect(requested.map((r) => r.type)).toEqual(["click", "key"]);
    expect(requested[0].reason).toContain("send the email");
    expect(requested[1].reason).toContain("submits the form");
  });

  it("pauses for Enter to send when only the key note matches a sensitive keyword", async () => {
    const script = [
      { note: "type the message", action: "type", text: "hi" },
      { note: "send the message", action: "key", key: "enter" },
      { note: "done", action: "done" },
    ];
    const driver = createFakeDriver();
    const model = createFakeModel(script, { normalize: norm });
    const requested = [];
    const result = await runTask({
      model,
      driver,
      task: "type and send hi",
      logger: nullLogger,
      approval: async (action, reason) => {
        requested.push({ type: action.type, reason });
        return true;
      },
    });
    expect(result.status).toBe("done");
    expect(requested).toHaveLength(1);
    expect(requested[0].type).toBe("key");
    expect(requested[0].reason).toContain("key press note");
  });

  it("blocks a sensitive action declined by the user", async () => {
    const driver = createFakeDriver();
    const model = createFakeModel(
      [
        { note: "pay now", action: "click", x: 10, y: 10 },
        { note: "done", action: "done" },
      ],
      { normalize: norm },
    );
    const result = await runTask({
      model,
      driver,
      task: "pay the bill",
      logger: nullLogger,
      confirmAll: false,
      approval: async () => false,
    });
    expect(result.status).toBe("blocked");
    expect(driver.calls.some((c) => c.kind === "execute")).toBe(false);
  });

  it("does not ask per-action when confirmAll is off, but still asks for risky typing", async () => {
    const driver = createFakeDriver();
    const model = createFakeModel(SCRIPT_SUCCESS, { normalize: norm });
    let requests = 0;
    const result = await runTask({
      model,
      driver,
      task: "type hello world in the editor",
      logger: nullLogger,
      confirmAll: false,
      approval: async () => {
        requests += 1;
        return true;
      },
    });
    expect(result.status).toBe("done");
    expect(requests).toBe(0);

    const riskyDriver = createFakeDriver();
    const riskyModel = createFakeModel(SCRIPT_RISKY, { normalize: norm });
    const blocked = await runTask({
      model: riskyModel,
      driver: riskyDriver,
      task: "clean the disk",
      logger: nullLogger,
      confirmAll: false,
      approval: async () => false,
    });
    expect(blocked.status).toBe("blocked");
    expect(riskyDriver.calls.some((c) => c.kind === "execute" && c.action?.type === "type")).toBe(false);
  });

  it("declining a click stops the task before it executes", async () => {
    const driver = createFakeDriver();
    const model = createFakeModel(SCRIPT_SUCCESS, { normalize: norm });
    const result = await runTask({
      model,
      driver,
      task: "type hello world in the editor",
      logger: nullLogger,
      confirmAll: true,
      approval: async () => false,
    });
    expect(result.status).toBe("blocked");
    expect(driver.calls.some((c) => c.kind === "execute")).toBe(false);
  });

  it("requires approval for risky typing and blocks when declined", async () => {
    const driver = createFakeDriver();
    const model = createFakeModel(SCRIPT_RISKY, { normalize: norm });
    const requests = [];
    const result = await runTask({
      model,
      driver,
      task: "clean the disk",
      logger: nullLogger,
      approval: async (action, reason) => {
        requests.push({ action, reason });
        return false;
      },
    });
    expect(result.status).toBe("blocked");
    expect(requests).toHaveLength(1);
    expect(requests[0].action.text).toContain("rm -rf");
    // nothing was executed
    expect(driver.calls.some((c) => c.kind === "execute" && c.action?.type === "type")).toBe(false);
  });

  it("executes risky typing after explicit approval", async () => {
    const driver = createFakeDriver();
    const model = createFakeModel(SCRIPT_RISKY, { normalize: norm });
    const result = await runTask({
      model,
      driver,
      task: "clean the disk",
      logger: nullLogger,
      approval: async () => true,
    });
    expect(result.status).toBe("done");
    expect(driver.calls.some((c) => c.kind === "execute" && c.action?.type === "type")).toBe(true);
  });

  it("reports 'stopped' when Stop cancels an in-flight model request", async () => {
    const driver = createFakeDriver();
    const controller = new AbortController();
    let seenSignal = null;
    const model = {
      normalize: norm,
      decide({ signal }) {
        seenSignal = signal;
        controller.abort(); // user presses Stop while the request is in flight
        return Promise.reject(new Error("model request cancelled"));
      },
    };
    const result = await runTask({
      model,
      driver,
      task: "t",
      logger: nullLogger,
      signal: controller.signal,
    });
    expect(result.status).toBe("stopped");
    expect(seenSignal).toBe(controller.signal);
    expect(driver.calls.some((c) => c.kind === "execute")).toBe(false);
  });

  it("drops an action that was approved but not yet executed when Stop arrives", async () => {
    const driver = createFakeDriver();
    const model = createFakeModel(SCRIPT_SUCCESS, { normalize: norm });
    const controller = new AbortController();
    const result = await runTask({
      model,
      driver,
      task: "t",
      logger: nullLogger,
      signal: controller.signal,
      confirmAll: true,
      approval: async () => {
        controller.abort(); // Stop pressed while the approval dialog was open
        return true;
      },
    });
    expect(result.status).toBe("stopped");
    expect(driver.calls.some((c) => c.kind === "execute")).toBe(false);
  });

  it("stops immediately when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await runTask({
      model: createFakeModel(SCRIPT_SUCCESS, { normalize: norm }),
      driver: createFakeDriver(),
      task: "t",
      logger: nullLogger,
      signal: controller.signal,
    });
    expect(result.status).toBe("stopped");
  });

  it("returns error for an empty task", async () => {
    const driver = createFakeDriver();
    const model = createFakeModel([], { normalize: norm });
    const result = await runTask({ model, driver, task: "   ", logger: nullLogger });
    expect(result.status).toBe("error");
    expect(driver.calls).toHaveLength(0);
  });

  it("survives an executing-driver failure and keeps going", async () => {
    const driver = createFakeDriver();
    const orig = driver.execute.bind(driver);
    driver.execute = async (action) => {
      if (action.type === "click") throw new Error("click failed");
      return orig(action);
    };
    const model = createFakeModel(
      [{ action: "click", x: 1, y: 1 }, { action: "done", note: "recovered" }],
      { normalize: norm },
    );
    const result = await runTask({ model, driver, task: "t", logger: nullLogger });
    expect(result.status).toBe("done");
  });
});
