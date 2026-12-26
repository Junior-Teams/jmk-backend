import "dotenv/config";
import os from "node:os";
import path from "node:path";

function intEnv(name, fallback) {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const config = {
  port: intEnv("PORT", 3000),
  host: process.env.HOST || "0.0.0.0",
  trustProxy: process.env.TRUST_PROXY !== "false",
  corsOrigin: process.env.CORS_ORIGIN || "*",
  logChatPreview: process.env.LOG_CHAT_PREVIEW !== "false",

  ai: {
    // auto | opencode | openai | mock
    provider: (process.env.AI_PROVIDER || "auto").trim().toLowerCase(),
    timeoutMs: intEnv("AI_TIMEOUT_MS", 15_000),
    mockFallback: process.env.AI_MOCK_FALLBACK === "true",

    opencode: {
      serviceFile:
        process.env.OPENCODE_SERVICE_FILE ||
        path.join(os.homedir(), ".local/state/opencode/service.json"),
      url: process.env.OPENCODE_URL || "",
      password: process.env.OPENCODE_PASSWORD || "",
      providerID: process.env.OPENCODE_MODEL_PROVIDER || "opencode-go",
      modelID: process.env.OPENCODE_MODEL || "deepseek-v4.1-flash-fast",
      fallbackModels: (
        process.env.OPENCODE_FALLBACK_MODELS ||
        "deepseek-v4.1-flash,glm-5.3-flash,qwen3.8-flash,minimax-m3.1-flash,mimo-v2.6-flash"
      )
        .split(",")
        .map((model) => model.trim())
        .filter(Boolean),
    },

    openai: {
      baseUrl: (process.env.OPENAI_COMPAT_BASE_URL || "").replace(/\/+$/, ""),
      apiKey: process.env.OPENAI_COMPAT_API_KEY || "",
      model: process.env.OPENAI_COMPAT_MODEL || "",
    },
  },

  chat: {
    maxMessageChars: intEnv("CHAT_MAX_MESSAGE_CHARS", 800),
    maxHistory: intEnv("CHAT_MAX_HISTORY", 8),
    maxHistoryChars: intEnv("CHAT_MAX_HISTORY_CHARS", 600),
    rateLimitWindowMs: intEnv("RATE_LIMIT_WINDOW_MS", 60_000),
    rateLimitMax: intEnv("RATE_LIMIT_MAX", 15),
  },

  poster: {
    maxPhotos: intEnv("POSTER_MAX_PHOTOS", 4),
    maxFileMb: intEnv("POSTER_MAX_FILE_MB", 8),
    rateLimitMax: intEnv("POSTER_RATE_LIMIT_MAX", 10),
    aiCopy: process.env.POSTER_AI_COPY !== "false",
    fontsDir: process.env.POSTER_FONTS_DIR || path.join(process.cwd(), "assets/fonts"),
    bgRemoval: {
      // none | imgly
      provider: (process.env.BG_REMOVAL_PROVIDER || "imgly").trim().toLowerCase(),
      // small (~40MB, cepat) | medium (~80MB, lebih rapi)
      model: (process.env.BG_REMOVAL_MODEL || "small").trim().toLowerCase(),
      maxPhotos: intEnv("BG_REMOVAL_MAX_PHOTOS", 1),
      timeoutMs: intEnv("BG_REMOVAL_TIMEOUT_MS", 90_000),
    },
  },
};
