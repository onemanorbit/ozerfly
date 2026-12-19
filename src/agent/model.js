// OpenAI-compatible chat-completions adapter. Bring your own model.
// One adapter serves OpenAI, OpenRouter, Groq, NVIDIA NIM and any
// OpenAI-compatible base URL, because they all share the same wire format.

export const PROVIDER_PRESETS = {
  openai: { label: "OpenAI", baseUrl: "https://api.openai.com/v1", hint: "e.g. gpt-4o-mini" },
  openrouter: { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", hint: "e.g. openai/gpt-4o-mini or google/gemini-3.5-flash" },
  groq: { label: "Groq", baseUrl: "https://api.groq.com/openai/v1", hint: "e.g. qwen/qwen3.8-27b" },
  nvidia: { label: "NVIDIA NIM", baseUrl: "https://integrate.api.nvidia.com/v1", hint: "e.g. nvidia/nemotron-3.5-super-vl-120b-a12b" },
  custom: { label: "Custom OpenAI-compatible", baseUrl: "", hint: "e.g. openai/gpt-4o-mini" },
};

export function joinUrl(base, path) {
  if (!base) throw new Error("base URL is required");
  return base.replace(/\/+$/, "") + "/" + path.replace(/^\/+/, "");
}

export function estimateTokens(text) {
  return Math.ceil(String(text || "").length / 4);
}

// Build the messages array for one vision round.
// Only the user's typed task is an instruction; the screenshot is data.
export function buildVisionMessages({ systemPrompt, task, imageBase64, history }) {
  const content = [
    { type: "text", text: `User task: ${task}` },
  ];
  if (imageBase64) {
    content.push({
      type: "image_url",
      image_url: { url: `data:image/jpeg;base64,${imageBase64}` },
    });
  }
  if (history && history.length) {
    const summary = history
      .map((h, i) => `${i + 1}. ${h.note || h.type}`)
      .join("\n");
    content.push({ type: "text", text: `Actions you already took (oldest first):\n${summary}` });
  }
  return [
    { role: "system", content: systemPrompt },
    { role: "user", content },
  ];
}

export class ModelError extends Error {
  constructor(message, { status, visionUnsupported } = {}) {
    super(message);
    this.name = "ModelError";
    this.status = status;
    this.visionUnsupported = visionUnsupported;
  }
}

function looksLikeVisionRejection(status, body) {
  if (status !== 400 && status !== 404 && status !== 422) return false;
  return /image|vision|multimodal|content part|image_url/i.test(String(body));
}

export const MODEL_TIMEOUT_MS = 60_000;
export const MODEL_MAX_RETRIES = 2;
export const MODEL_RETRY_BASE_MS = 500;

export function shouldRetryStatus(status) {
  return status === 503 || (status >= 500 && status <= 599);
}

// Plain-language message for provider failures. 410 means the model id was
// retired; transient 5xx/503 are retried before this is shown.
export function providerErrorMessage(status, bodyText = "") {
  if (status === 410) {
    return "This model was retired by the provider; pick another model.";
  }
  if (status === 503 || (status >= 500 && status <= 599)) {
    return `Your AI provider is temporarily unavailable (${status}). Try again in a few minutes or switch provider.`;
  }
  return `model API error ${status}: ${String(bodyText || "").slice(0, 300)}`;
}

function abortableDelay(ms, signal) {
  if (!(ms > 0)) return Promise.resolve();
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });
}

// One call to an OpenAI-compatible /chat/completions endpoint.
// `timeoutMs` bounds each attempt; `signal` lets the caller cancel it
// (e.g. when the user presses Stop). HTTP 503 and other 5xx replies are
// retried up to `maxRetries` times with short exponential backoff.
export async function callModel({
  baseUrl,
  apiKey,
  model,
  messages,
  fetchImpl = fetch,
  timeoutMs = MODEL_TIMEOUT_MS,
  signal = null,
  maxRetries = MODEL_MAX_RETRIES,
  retryBaseMs = MODEL_RETRY_BASE_MS,
  sleep = abortableDelay,
}) {
  if (!baseUrl) throw new ModelError("no base URL configured");
  if (!apiKey) throw new ModelError("no API key configured");
  if (!model) throw new ModelError("no model configured");
  if (signal?.aborted) throw new ModelError("model request cancelled before it started");
  const url = joinUrl(baseUrl, "chat/completions");

  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (signal) signal.addEventListener("abort", onExternalAbort, { once: true });
    let pendingRetry = false;
    try {
      let res;
      let bodyText;
      try {
        res = await fetchImpl(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages,
            max_tokens: 500,
            temperature: 0,
          }),
          signal: controller.signal,
        });
        bodyText = await res.text();
      } catch (err) {
        if (controller.signal.aborted && !signal?.aborted) {
          throw new ModelError(`model request timed out after ${Math.round(timeoutMs / 1000)}s`);
        }
        if (signal?.aborted) {
          throw new ModelError("model request cancelled");
        }
        if (err instanceof ModelError) throw err;
        throw new ModelError(`network error calling model: ${err.message}`);
      }
      if (!res.ok) {
        if (shouldRetryStatus(res.status) && attempt < maxRetries) {
          pendingRetry = true;
        } else {
          throw new ModelError(providerErrorMessage(res.status, bodyText), {
            status: res.status,
            visionUnsupported: looksLikeVisionRejection(res.status, bodyText),
          });
        }
      } else {
        return parseModelContent(bodyText);
      }
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onExternalAbort);
    }
    if (pendingRetry) {
      await sleep(retryBaseMs * 2 ** attempt, signal);
      if (signal?.aborted) throw new ModelError("model request cancelled");
    }
  }
}

// POST helper that retries 503/5xx a couple of times (used by Test key).
export async function fetchWithRetry({
  url,
  init = {},
  fetchImpl = fetch,
  maxRetries = MODEL_MAX_RETRIES,
  retryBaseMs = MODEL_RETRY_BASE_MS,
  sleep = abortableDelay,
}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetchImpl(url, init);
    const bodyText = await res.text();
    if (shouldRetryStatus(res.status) && attempt < maxRetries) {
      await sleep(retryBaseMs * 2 ** attempt);
      continue;
    }
    return { status: res.status, bodyText };
  }
}

// Parse the chat-completions response body and return the assistant message.
export function parseModelContent(bodyText) {
  let data;
  try {
    data = JSON.parse(bodyText);
  } catch {
    throw new ModelError("model API returned non-JSON body");
  }
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new ModelError("model returned empty content");
  }
  return content;
}

// Interpret the response to the "Test key" probe. Any HTTP 2xx means the key
// and model were accepted; reasoning models may spend the token budget on
// hidden reasoning and return empty content, which is still a working key.
export function classifyTestKeyResponse({ status, bodyText = "" }) {
  const body = String(bodyText || "");
  if (status >= 200 && status < 300) {
    let content = "";
    try {
      const data = JSON.parse(body);
      const raw = data?.choices?.[0]?.message?.content;
      if (typeof raw === "string") content = raw.trim();
    } catch {
      // A 2xx reply is enough; a non-JSON body does not make the key invalid.
    }
    return {
      ok: true,
      result: "works",
      message: content || "the provider accepted the key (HTTP " + status + ")",
    };
  }
  if (status === 401 || status === 403) return { ok: true, result: "rejected" };
  if (looksLikeVisionRejection(status, body)) return { ok: true, result: "vision-unsupported" };
  if (status === 410 || shouldRetryStatus(status)) {
    return { ok: true, result: "error", message: providerErrorMessage(status, body) };
  }
  return { ok: true, result: "error", message: `API error ${status}: ${body.slice(0, 200)}` };
}
