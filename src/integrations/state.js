import { randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { httpError } from "../middlewares/error.js";

const AUDIENCE = "ads-integration-oauth";
const TTL_SECONDS = 10 * 60;

// Nonces already redeemed, so a callback URL cannot be replayed. Per-process:
// fine for a single instance; move to the database if the API is scaled out.
const usedNonces = new Map();

function secret() {
  if (!process.env.JWT_SECRET) throw httpError(500, "JWT_SECRET belum dikonfigurasi.");
  return process.env.JWT_SECRET;
}

function pruneNonces(now = Date.now()) {
  for (const [nonce, expiresAt] of usedNonces) if (expiresAt <= now) usedNonces.delete(nonce);
}

export function signState({ businessId, userId, provider }) {
  const nonce = randomBytes(16).toString("base64url");
  return jwt.sign({ businessId, userId, provider, nonce }, secret(), { audience: AUDIENCE, expiresIn: TTL_SECONDS });
}

/** Verifies signature, audience, expiry and provider, and burns the nonce. */
export function consumeState(state, expectedProvider) {
  let claims;
  try {
    claims = jwt.verify(state, secret(), { audience: AUDIENCE });
  } catch (error) {
    throw httpError(400, error?.name === "TokenExpiredError" ? "Sesi menghubungkan akun kedaluwarsa. Coba lagi." : "Parameter state tidak valid.");
  }
  if (claims.provider !== expectedProvider || typeof claims.businessId !== "string" || typeof claims.nonce !== "string") {
    throw httpError(400, "Parameter state tidak valid.");
  }
  pruneNonces();
  if (usedNonces.has(claims.nonce)) throw httpError(400, "Tautan ini sudah dipakai. Mulai ulang proses menghubungkan akun.");
  usedNonces.set(claims.nonce, claims.exp * 1000);
  return claims;
}
