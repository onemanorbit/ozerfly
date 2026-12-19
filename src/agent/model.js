// OpenAI-compatible chat-completions adapter. Bring your own model.
// One adapter serves OpenAI, OpenRouter, Groq, NVIDIA NIM and any
// OpenAI-compatible base URL, because they all share the same wire format.

export const PROVIDER_PRESETS = {
  openai: { label: "OpenAI", baseUrl: "https://api.openai.com/v1", hint: "e.g. gpt-4o-mini" },
  openrouter: { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", hint: "e.g. openai/gpt-4o-mini" },
  groq: { label: "Groq", baseUrl: "https://api.groq.com/openai/v1", hint: "e.g. llama-3.2-90b-vision-preview" },
  nvidia: { label: "NVIDIA NIM", baseUrl: "https://integrate.api.nvidia.com/v1", hint: "e.g. meta/llama-3.2-90b-vision-instruct" },
  custom: { label: "Custom OpenAI-compatible", baseUrl: "", hint: "base URL + model name" },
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

// One call to an OpenAI-compatible /chat/completions endpoint.
// `timeoutMs` bounds the whole request; `signal` lets the caller cancel it
// (e.g. when the user presses Stop).
export async function callModel({
  baseUrl,
  apiKey,
  model,
  messages,
  fetchImpl = fetch,
  timeoutMs = MODEL_TIMEOUT_MS,
  signal = null,
}) {
  if (!baseUrl) throw new ModelError("no base URL configured");
  if (!apiKey) throw new ModelError("no API key configured");
  if (!model) throw new ModelError("no model configured");
  if (signal?.aborted) throw new ModelError("model request cancelled before it started");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (signal) signal.addEventListener("abort", onExternalAbort, { once: true });
  let res;
  try {
    res = await fetchImpl(joinUrl(baseUrl, "chat/completions"), {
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
    const bodyText = await res.text();
    if (!res.ok) {
      throw new ModelError(
        `model API error ${res.status}: ${bodyText.slice(0, 300)}`,
        { status: res.status, visionUnsupported: looksLikeVisionRejection(res.status, bodyText) },
      );
    }
    return parseModelContent(bodyText);
  } catch (err) {
    if (controller.signal.aborted && !signal?.aborted) {
      throw new ModelError(`model request timed out after ${Math.round(timeoutMs / 1000)}s`);
    }
    if (signal?.aborted) {
      throw new ModelError("model request cancelled");
    }
    if (err instanceof ModelError) throw err;
    throw new ModelError(`network error calling model: ${err.message}`);
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", onExternalAbort);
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
  return { ok: true, result: "error", message: `API error ${status}: ${body.slice(0, 200)}` };
}
