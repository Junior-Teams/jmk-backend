import { config } from "../config.js";

export class ProviderError extends Error {
  /**
   * @param {"google"|"meta"} provider
   * @param {number} status HTTP status to return to our client
   * @param {string} message message safe to show the user
   * @param {{ code?: string|number, authExpired?: boolean, detail?: unknown }} [extra]
   */
  constructor(provider, status, message, extra = {}) {
    super(message);
    this.provider = provider;
    this.status = status;
    this.code = extra.code;
    this.authExpired = Boolean(extra.authExpired);
    this.detail = extra.detail;
    // Messages are written for end users, so the error handler may show them even for 5xx.
    this.expose = true;
  }
}

const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * fetch + JSON with timeout and up to 2 retries on 429/5xx/network errors.
 * `parseError(status, body)` turns a non-2xx response into a ProviderError.
 */
export async function requestJson(provider, url, { method = "GET", headers = {}, body, form, parseError, retries = 2 } = {}) {
  const init = { method, headers: { accept: "application/json", ...headers } };
  if (form) {
    init.body = new URLSearchParams(form).toString();
    init.headers["content-type"] = "application/x-www-form-urlencoded";
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers["content-type"] = "application/json";
  }

  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await fetch(url, { ...init, signal: AbortSignal.timeout(config.integrations.requestTimeoutMs) });
    } catch (error) {
      if (attempt < retries) {
        await sleep(400 * 2 ** attempt);
        continue;
      }
      const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
      throw new ProviderError(provider, 504, timedOut ? "Layanan iklan tidak merespons (timeout)." : "Tidak dapat terhubung ke layanan iklan.");
    }

    const text = await response.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }

    if (response.ok) return json ?? {};
    if (RETRYABLE.has(response.status) && attempt < retries) {
      const retryAfter = Number(response.headers.get("retry-after"));
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 5) * 1000 : 400 * 2 ** attempt);
      continue;
    }
    throw parseError ? parseError(response.status, json ?? text) : new ProviderError(provider, 502, `Layanan iklan mengembalikan HTTP ${response.status}.`);
  }
}
