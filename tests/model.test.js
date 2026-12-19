import { describe, it, expect, vi } from "vitest";
import { joinUrl, buildVisionMessages, callModel, classifyTestKeyResponse, ModelError, PROVIDER_PRESETS } from "../src/agent/model.js";
import { SYSTEM_PROMPT } from "../src/agent/prompts.js";

describe("joinUrl", () => {
  it("joins without double slashes", () => {
    expect(joinUrl("https://api.openai.com/v1", "chat/completions")).toBe("https://api.openai.com/v1/chat/completions");
    expect(joinUrl("https://api.openai.com/v1/", "chat/completions")).toBe("https://api.openai.com/v1/chat/completions");
  });
  it("requires a base url", () => {
    expect(() => joinUrl("", "x")).toThrow();
  });
});

describe("buildVisionMessages", () => {
  it("sends the screenshot as an image_url data part", () => {
    const messages = buildVisionMessages({
      systemPrompt: SYSTEM_PROMPT,
      task: "open settings",
      imageBase64: "QUJD",
      history: [],
    });
    expect(messages[0].role).toBe("system");
    expect(messages[1].role).toBe("user");
    expect(messages[1].content[0].text).toContain("open settings");
    expect(messages[1].content[1].type).toBe("image_url");
    expect(messages[1].content[1].image_url.url).toBe("data:image/jpeg;base64,QUJD");
  });

  it("includes prior actions so the model can verify its own steps", () => {
    const messages = buildVisionMessages({
      systemPrompt: SYSTEM_PROMPT,
      task: "t",
      imageBase64: "QUJD",
      history: [{ type: "click", x: 1, y: 2, note: "opened menu" }],
    });
    const text = messages[1].content.find((c) => c.type === "text" && c.text.includes("Actions you already took"));
    expect(text.text).toContain("opened menu");
  });
});

describe("callModel", () => {
  const base = { baseUrl: "https://m.example/v1", apiKey: "sk-test", model: "vision-model" };

  function mockFetch(body, ok = true, status = 200) {
    return vi.fn(async () => ({
      ok,
      status,
      text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    }));
  }

  it("posts an OpenAI-compatible chat completion with bearer auth", async () => {
    const fetchImpl = mockFetch({ choices: [{ message: { content: '{"action":"done"}' } }] });
    const out = await callModel({ ...base, messages: [{ role: "user", content: "hi" }], fetchImpl });
    expect(out).toBe('{"action":"done"}');
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://m.example/v1/chat/completions");
    expect(init.method).toBe("POST");
    expect(init.headers.authorization).toBe("Bearer sk-test");
    const sent = JSON.parse(init.body);
    expect(sent.model).toBe("vision-model");
    expect(sent.messages[0].role).toBe("user");
  });

  it("never puts the API key in the body or URL", async () => {
    const fetchImpl = mockFetch({ choices: [{ message: { content: "x" } }] });
    await callModel({ ...base, messages: [], fetchImpl });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).not.toContain("sk-test");
    expect(init.body).not.toContain("sk-test");
  });

  it("throws ModelError for missing config", async () => {
    await expect(callModel({ ...base, apiKey: "", messages: [] })).rejects.toBeInstanceOf(ModelError);
    await expect(callModel({ ...base, baseUrl: "", messages: [] })).rejects.toBeInstanceOf(ModelError);
  });

  it("marks vision rejection errors so the UI can hint the user", async () => {
    const fetchImpl = mockFetch("error: model does not support image input", false, 400);
    const err = await callModel({ ...base, messages: [], fetchImpl }).catch((e) => e);
    expect(err).toBeInstanceOf(ModelError);
    expect(err.visionUnsupported).toBe(true);
  });

  it("wraps network failures as ModelError", async () => {
    const fetchImpl = vi.fn(async () => { throw new Error("ECONNREFUSED"); });
    await expect(callModel({ ...base, messages: [], fetchImpl })).rejects.toThrow(/network error/);
  });

  function hangingFetch() {
    return vi.fn((_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => {
        const err = new Error("The operation was aborted");
        err.name = "AbortError";
        reject(err);
      });
    }));
  }

  it("times out a request that never answers", async () => {
    const fetchImpl = hangingFetch();
    await expect(
      callModel({ ...base, messages: [], fetchImpl, timeoutMs: 50 }),
    ).rejects.toThrow(/timed out/);
  });

  it("cancels an in-flight request when the caller's signal aborts", async () => {
    const controller = new AbortController();
    const fetchImpl = hangingFetch();
    const p = callModel({ ...base, messages: [], fetchImpl, signal: controller.signal });
    setTimeout(() => controller.abort(), 30);
    await expect(p).rejects.toThrow(/cancelled/);
  });

  it("refuses to start a request when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchImpl = hangingFetch();
    await expect(
      callModel({ ...base, messages: [], fetchImpl, signal: controller.signal }),
    ).rejects.toThrow(/cancelled/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("passes an abort signal to fetch so the socket is really released", async () => {
    const fetchImpl = mockFetch({ choices: [{ message: { content: "ok" } }] });
    await callModel({ ...base, messages: [], fetchImpl, signal: new AbortController().signal });
    const [, init] = fetchImpl.mock.calls[0];
    expect(init.signal).toBeDefined();
  });
});

describe("Test key result classification", () => {
  it("treats a 200 reply with empty content as a working key (reasoning models)", () => {
    const body = JSON.stringify({
      choices: [{ message: { role: "assistant", content: "" }, finish_reason: "length" }],
    });
    const result = classifyTestKeyResponse({ status: 200, bodyText: body });
    expect(result.ok).toBe(true);
    expect(result.result).toBe("works");
    expect(result.message).toMatch(/accepted the key/);
  });

  it("treats a 200 reply with no message content at all as a working key", () => {
    const body = JSON.stringify({ choices: [{ message: { role: "assistant", reasoning_content: "thinking…" } }] });
    expect(classifyTestKeyResponse({ status: 200, bodyText: body }).result).toBe("works");
  });

  it("returns the model's reply when the 200 answer has content", () => {
    const body = JSON.stringify({ choices: [{ message: { content: "  ok  " } }] });
    const result = classifyTestKeyResponse({ status: 200, bodyText: body });
    expect(result.result).toBe("works");
    expect(result.message).toBe("ok");
  });

  it("treats another 2xx status as working too", () => {
    expect(classifyTestKeyResponse({ status: 201, bodyText: "" }).result).toBe("works");
  });

  it("reports 401 and 403 as rejected", () => {
    expect(classifyTestKeyResponse({ status: 401, bodyText: "unauthorized" }).result).toBe("rejected");
    expect(classifyTestKeyResponse({ status: 403, bodyText: "forbidden" }).result).toBe("rejected");
  });

  it("reports an image rejection as vision-unsupported", () => {
    const result = classifyTestKeyResponse({
      status: 400,
      bodyText: "this model does not support image_url content",
    });
    expect(result.result).toBe("vision-unsupported");
  });

  it("reports other errors with the status code", () => {
    const result = classifyTestKeyResponse({ status: 500, bodyText: "boom" });
    expect(result.result).toBe("error");
    expect(result.message).toContain("500");
  });
});

describe("provider presets", () => {
  it("covers OpenAI, OpenRouter, Groq, NVIDIA and custom endpoints", () => {
    expect(Object.keys(PROVIDER_PRESETS).sort()).toEqual(["custom", "groq", "nvidia", "openai", "openrouter"]);
    for (const [name, preset] of Object.entries(PROVIDER_PRESETS)) {
      if (name !== "custom") expect(preset.baseUrl).toMatch(/^https:\/\//);
    }
  });
});
