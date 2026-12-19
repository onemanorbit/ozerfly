import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { joinUrl, buildVisionMessages, callModel, classifyTestKeyResponse, fetchWithRetry, ModelError, PROVIDER_PRESETS } from "../src/agent/model.js";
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

  it("explains 503/5xx plainly after retries are exhausted", () => {
    const r503 = classifyTestKeyResponse({ status: 503, bodyText: "<html>Service Unavailable</html>" });
    expect(r503.result).toBe("error");
    expect(r503.message).toBe(
      "Your AI provider is temporarily unavailable (503). Try again in a few minutes or switch provider.",
    );
    const r500 = classifyTestKeyResponse({ status: 500, bodyText: "boom" });
    expect(r500.message).toBe(
      "Your AI provider is temporarily unavailable (500). Try again in a few minutes or switch provider.",
    );
  });

  it("explains a 410 as a retired model", () => {
    const r = classifyTestKeyResponse({ status: 410, bodyText: "model retired" });
    expect(r.result).toBe("error");
    expect(r.message).toBe("This model was retired by the provider; pick another model.");
  });
});

describe("provider retries", () => {
  const base = { baseUrl: "https://m.example/v1", apiKey: "sk-test", model: "vision-model" };

  function mockStatus(status, body = "unavailable") {
    return vi.fn(async () => ({
      ok: status >= 200 && status < 300,
      status,
      text: async () => body,
    }));
  }

  it("retries 503 twice with short backoff, then shows a plain message", async () => {
    const fetchImpl = mockStatus(503, "<html>Service Unavailable</html>");
    const delays = [];
    const err = await callModel({
      ...base,
      messages: [],
      fetchImpl,
      retryBaseMs: 100,
      sleep: async (ms) => delays.push(ms),
    }).catch((e) => e);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([100, 200]);
    expect(err).toBeInstanceOf(ModelError);
    expect(err.status).toBe(503);
    expect(err.message).toBe(
      "Your AI provider is temporarily unavailable (503). Try again in a few minutes or switch provider.",
    );
  });

  it("retries other 5xx twice and succeeds when a later attempt works", async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      if (calls < 3) return { ok: false, status: 502, text: async () => "bad gateway" };
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ choices: [{ message: { content: "{\"action\":\"done\"}" } }] }),
      };
    });
    const delays = [];
    const out = await callModel({
      ...base,
      messages: [],
      fetchImpl,
      retryBaseMs: 250,
      sleep: async (ms) => delays.push(ms),
    });
    expect(out).toBe('{"action":"done"}');
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([250, 500]);
  });

  it("does not retry 410 and explains the model was retired", async () => {
    const fetchImpl = mockStatus(410, "Gone");
    const sleep = vi.fn(async () => {});
    const err = await callModel({ ...base, messages: [], fetchImpl, sleep }).catch((e) => e);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
    expect(err.message).toBe("This model was retired by the provider; pick another model.");
  });

  it("does not retry ordinary 4xx errors", async () => {
    for (const status of [400, 401]) {
      const fetchImpl = mockStatus(status, "nope");
      const sleep = vi.fn(async () => {});
      await callModel({ ...base, messages: [], fetchImpl, sleep }).catch(() => {});
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
    }
  });

  it("stops between retries when the caller cancels", async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn(async () => {
      controller.abort();
      return { ok: false, status: 503, text: async () => "busy" };
    });
    const err = await callModel({
      ...base,
      messages: [],
      fetchImpl,
      signal: controller.signal,
      sleep: async () => {},
    }).catch((e) => e);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(err.message).toMatch(/cancelled/);
  });

  it("fetchWithRetry retries 503/5xx twice for Test key, but not 410", async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      return { status: calls < 3 ? 503 : 200, text: async () => (calls < 3 ? "busy" : "{}") };
    });
    const delays = [];
    const res = await fetchWithRetry({
      url: "https://m.example/v1/chat/completions",
      fetchImpl,
      retryBaseMs: 10,
      sleep: async (ms) => delays.push(ms),
    });
    expect(calls).toBe(3);
    expect(delays).toEqual([10, 20]);
    expect(res).toEqual({ status: 200, bodyText: "{}" });

    const goneFetch = vi.fn(async () => ({ status: 410, text: async () => "retired" }));
    const goneSleep = vi.fn(async () => {});
    const gone = await fetchWithRetry({ url: "https://m.example/v1/chat/completions", fetchImpl: goneFetch, sleep: goneSleep });
    expect(gone).toEqual({ status: 410, bodyText: "retired" });
    expect(goneFetch).toHaveBeenCalledTimes(1);
    expect(goneSleep).not.toHaveBeenCalled();
  });
});

describe("provider presets", () => {
  it("covers OpenAI, OpenRouter, Groq, NVIDIA and custom endpoints", () => {
    expect(Object.keys(PROVIDER_PRESETS).sort()).toEqual(["custom", "groq", "nvidia", "openai", "openrouter"]);
    for (const [name, preset] of Object.entries(PROVIDER_PRESETS)) {
      if (name !== "custom") expect(preset.baseUrl).toMatch(/^https:\/\//);
    }
  });

  it("never suggests the retired Llama vision models anywhere in the app source", () => {
    for (const file of ["src/agent/model.js", "src/renderer/renderer.js", "src/renderer/index.html"]) {
      const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
      expect(text, file).not.toMatch(/llama-3\.2-90b-vision/);
    }
  });

  it("suggests current live vision models and uses one as the model placeholder", () => {
    expect(PROVIDER_PRESETS.nvidia.hint).toContain("nvidia/nemotron-3.5-super-vl-120b-a12b");
    expect(PROVIDER_PRESETS.openrouter.hint).toContain("openai/gpt-4o-mini");
    expect(PROVIDER_PRESETS.groq.hint).toContain("qwen/qwen3.8-27b");
    const html = readFileSync(new URL("../src/renderer/index.html", import.meta.url), "utf8");
    expect(html).toContain("nvidia|nvidia/nemotron-3.5-super-vl-120b-a12b");
    expect(html).toContain("nvidia|nvidia/nemotron-3-nano-omni-30b-a3b-reasoning");
    expect(html).toContain("openrouter|google/gemini-3.5-flash");
    expect(html).toContain("openrouter|anthropic/claude-haiku-4.5");
    expect(html).toContain("groq|qwen/qwen3.8-27b");
    const placeholder = html.match(/id="model"[^>]*placeholder="([^"]*)"/)?.[1] || "";
    expect(placeholder).toContain("nvidia/nemotron-3.5-super-vl-120b-a12b");
  });
});
