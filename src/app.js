import cors from "cors";
import express from "express";
import { rateLimit } from "express-rate-limit";
import { config } from "./config.js";
import { requestLogger } from "./middleware/requestLogger.js";
import chatRoutes from "./routes/chat.js";
import posterRoutes from "./routes/poster.js";
import { resolveProvider } from "./services/ai.js";
import { getPosterStyles } from "./services/poster.js";
import authRoutes from "./routes/auth.js";
import inventoryRoutes from "./routes/inventory.js";
import financeRoutes from "./routes/finance.js";
import plannerRoutes from "./routes/planner.js";
import adsRoutes from "./routes/ads.js";
import approvalsRoutes from "./routes/approvals.js";
import integrationsRoutes from "./routes/integrations.js";
import { requireAuth } from "./middlewares/auth.js";
import { errorHandler } from "./middlewares/error.js";

export const app = express();

if (config.trustProxy) {
  app.set("trust proxy", 1);
}

app.disable("x-powered-by");
app.use(requestLogger);
app.use(
  cors({
    origin:
      config.corsOrigin === "*"
        ? "*"
        : config.corsOrigin.split(",").map((origin) => origin.trim()).filter(Boolean),
  })
);
app.use(express.json({ limit: "32kb" }));

app.get("/api/health", (_req, res) => {
  let provider = config.ai.provider;
  let aiReady = true;
  try {
    provider = resolveProvider(config.ai);
  } catch (err) {
    aiReady = false;
    provider = err.message;
  }
  res.json({
    ok: true,
    service: "jmk-backend",
    provider,
    aiReady,
    time: new Date().toISOString(),
  });
});

app.get("/api/umkm/poster/styles", (_req, res) => {
  res.json({ data: getPosterStyles() });
});

const chatLimiter = rateLimit({
  windowMs: config.chat.rateLimitWindowMs,
  limit: config.chat.rateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Terlalu banyak pesan. Coba lagi sebentar lagi ya.",
    reply: "Terlalu banyak pesan. Coba lagi sebentar lagi ya.",
  },
});

const posterLimiter = rateLimit({
  windowMs: config.chat.rateLimitWindowMs,
  limit: config.poster.rateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Terlalu banyak request poster. Coba lagi sebentar lagi ya.",
  },
});

// Limiters are scoped to their endpoints; mounted on "/api" they throttled every route.
app.use("/api/umkm/chat", chatLimiter);
app.use("/api/umkm/poster", posterLimiter);
app.use("/api", chatRoutes);
app.use("/api", posterRoutes);

app.use("/api/auth", authRoutes);
app.use("/api/inventory", requireAuth, inventoryRoutes);
app.use("/api/finance", requireAuth, financeRoutes);
app.use("/api/planner", requireAuth, plannerRoutes);
app.use("/api/ads", requireAuth, adsRoutes);
app.use("/api/approvals", requireAuth, approvalsRoutes);
// Auth is applied per route: the OAuth callback is called by Google/Meta without a token.
app.use("/api/integrations", integrationsRoutes);

app.use((_req, res) => {
  res.status(404).json({ error: "Endpoint tidak ditemukan." });
});

app.use(errorHandler);

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err?.type === "entity.parse.failed" || err?.type === "entity.too.large") {
    return res.status(400).json({ error: "Format request tidak valid." });
  }
  if (err?.code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({ error: "Ukuran file terlalu besar." });
  }
  console.error("[http] unhandled error:", err);
  return res.status(500).json({ error: "Terjadi kesalahan di server." });
});
