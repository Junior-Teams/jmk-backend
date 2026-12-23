export function requestLogger(req, res, next) {
  const startedAt = process.hrtime.bigint();
  const startedAtDate = new Date().toISOString();
  const ip = req.ip || req.socket?.remoteAddress || "-";
  const path = req.originalUrl || req.url;

  console.log(`[http] ${startedAtDate} -> ${req.method} ${path} ip=${ip}`);

  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - startedAt) / 1e6;
    console.log(
      `[http] ${new Date().toISOString()} <- ${req.method} ${path} ${res.statusCode} ${ms.toFixed(0)}ms ip=${ip}`
    );
  });

  next();
}
