import fs from "node:fs";
import { config } from "../config.js";

export function resolveProvider(ai = config.ai) {
  if (ai.provider === "mock") return "mock";
  if (ai.provider === "opencode") return "opencode";
  if (ai.provider === "openai") {
    if (!ai.openai.baseUrl || !ai.openai.apiKey || !ai.openai.model) {
      throw new Error(
        "AI_PROVIDER=openai butuh OPENAI_COMPAT_BASE_URL, OPENAI_COMPAT_API_KEY, dan OPENAI_COMPAT_MODEL"
      );
    }
    return "openai";
  }

  // auto
  if (ai.openai.baseUrl && ai.openai.apiKey && ai.openai.model) return "openai";
  return "opencode";
}

function readOpencodeService(opencodeConfig) {
  if (opencodeConfig.url && opencodeConfig.password) {
    return {
      url: opencodeConfig.url.replace(/\/+$/, ""),
      password: opencodeConfig.password,
    };
  }

  let raw;
  try {
    raw = fs.readFileSync(opencodeConfig.serviceFile, "utf8");
  } catch (err) {
    throw new Error(
      `Service OpenCode tidak ditemukan di ${opencodeConfig.serviceFile}. ` +
        "Pastikan OpenCode service sudah jalan (opencode serve --service / opencode service start). " +
        `Detail: ${err.code || err.message}`
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Format ${opencodeConfig.serviceFile} tidak valid`);
  }

  const url = opencodeConfig.url || parsed.url;
  const password = opencodeConfig.password || parsed.password;
  if (!url || !password) {
    throw new Error(`Field url/password tidak ada di ${opencodeConfig.serviceFile}`);
  }

  return { url: String(url).replace(/\/+$/, ""), password: String(password) };
}

async function withTimeout(timeoutMs, fn) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fn(controller.signal);
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error(`AI request timeout setelah ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function requestOpencodeModel(service, prompt, providerID, modelID, timeoutMs) {
  return withTimeout(timeoutMs, async (signal) => {
    const res = await fetch(`${service.url}/api/experimental/generate/text`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization:
          "Basic " + Buffer.from(`opencode:${service.password}`).toString("base64"),
      },
      body: JSON.stringify({
        prompt,
        model: { providerID, id: modelID },
      }),
      signal,
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      const err = new Error(
        `OpenCode HTTP ${res.status}${body ? `: ${body.slice(0, 200)}` : ""}`
      );
      err.status = res.status;
      throw err;
    }

    const json = await res.json();
    const text = json?.data?.text;
    if (typeof text !== "string" || !text.trim()) {
      throw new Error("OpenCode mengembalikan jawaban kosong");
    }
    return text.trim();
  });
}

async function callOpencode(prompt, ai) {
  const service = readOpencodeService(ai.opencode);
  const { providerID, modelID, fallbackModels } = ai.opencode;
  const models = [
    modelID,
    ...fallbackModels.filter((model) => model !== modelID),
  ];

  let lastError;
  for (let i = 0; i < models.length; i++) {
    const currentModel = models[i];
    try {
      return await requestOpencodeModel(
        service,
        prompt,
        providerID,
        currentModel,
        ai.timeoutMs
      );
    } catch (err) {
      lastError = err;
      const retryable = [404, 429, 502, 503].includes(err.status);
      if (!retryable || i === models.length - 1) throw err;
      console.warn(
        `[ai] model ${providerID}/${currentModel} gagal (${err.status}), coba ${providerID}/${models[i + 1]}`
      );
    }
  }
  throw lastError;
}

async function callOpenai(prompt, ai) {
  const { baseUrl, apiKey, model } = ai.openai;

  return withTimeout(ai.timeoutMs, async (signal) => {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.5,
        messages: [{ role: "user", content: prompt }],
      }),
      signal,
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(
        `OpenAI-compatible HTTP ${res.status}${body ? `: ${body.slice(0, 200)}` : ""}`
      );
    }

    const json = await res.json();
    const text = json?.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text.trim()) {
      throw new Error("Provider OpenAI-compatible mengembalikan jawaban kosong");
    }
    return text.trim();
  });
}

function mockReply(prompt) {
  const match = prompt.match(/Pengguna:\s*([\s\S]*?)\s*\n*(?:Asisten:|$)/);
  const question = (match?.[1] || "rencana usaha").trim().slice(0, 160);
  return [
    `[mode mock] Ini jawaban contoh untuk: "${question}".`,
    "Untuk jawaban AI sungguhan, jalankan OpenCode service dan set AI_PROVIDER=opencode (atau isi konfigurasi OpenAI-compatible).",
  ].join(" ");
}

export async function generateText(prompt) {
  const provider = resolveProvider(config.ai);

  if (provider === "mock") {
    return { text: mockReply(prompt), provider };
  }

  try {
    const text =
      provider === "openai"
        ? await callOpenai(prompt, config.ai)
        : await callOpencode(prompt, config.ai);
    return { text, provider };
  } catch (err) {
    if (config.ai.mockFallback) {
      console.warn(`[ai] provider ${provider} gagal, pakai fallback mock: ${err.message}`);
      return { text: mockReply(prompt), provider: "mock-fallback" };
    }
    throw err;
  }
}
