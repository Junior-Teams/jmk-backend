export function errorHandler(err, _req, res, _next) {
  if (err?.type === "entity.parse.failed" || err?.type === "entity.too.large") {
    return res.status(400).json({ error: "Format request tidak valid." });
  }
  if (err?.code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({ error: "Ukuran file terlalu besar." });
  }
  const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500 && !err.expose) console.error("[http] unhandled error:", err);
  const body = { ok: false, error: status >= 500 && !err.expose ? "Terjadi kesalahan di server." : err.message };
  // Ad-platform errors tell the frontend which provider failed and whether to reconnect.
  if (err?.provider) Object.assign(body, { provider: err.provider, reconnect: Boolean(err.authExpired) });
  return res.status(status).json(body);
}

export function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}
