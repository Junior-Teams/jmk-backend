// OAuth callbacks carry an authorization code and signed state that must not reach logs.
const SENSITIVE_PARAMS = ["code", "state", "access_token", "id_token"];

function redact(url) {
  const queryStart = url.indexOf("?");
  if (queryStart === -1) return url;
  const params = new URLSearchParams(url.slice(queryStart + 1));
  for (const name of SENSITIVE_PARAMS) if (params.has(name)) params.set(name, "[redacted]");
  return `${url.slice(0, queryStart)}?${params}`;
}

export function requestLogger(req, res, next) {
  const startedAt = process.hrtime.bigint();
  const startedAtDate = new Date().toISOString();
  const ip = req.ip || req.socket?.remoteAddress || "-";
  const path = redact(req.originalUrl || req.url);

  console.log(`[http] ${startedAtDate} -> ${req.method} ${path} ip=${ip}`);

  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - startedAt) / 1e6;
    console.log(
      `[http] ${new Date().toISOString()} <- ${req.method} ${path} ${res.statusCode} ${ms.toFixed(0)}ms ip=${ip}`
    );
  });

  next();
}
