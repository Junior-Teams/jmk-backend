import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";

process.env.AI_PROVIDER = "mock";
process.env.TRUST_PROXY = "false";
process.env.JWT_SECRET = "test-secret-for-integrations";
process.env.INTEGRATION_ENCRYPTION_KEY = randomBytes(32).toString("base64");
process.env.FRONTEND_URL = "http://localhost:3000";
process.env.GOOGLE_ADS_CLIENT_ID = "client-id.apps.googleusercontent.com";
process.env.GOOGLE_ADS_CLIENT_SECRET = "client-secret";
process.env.GOOGLE_ADS_REDIRECT_URI = "http://localhost:4000/api/integrations/google/callback";
process.env.META_APP_ID = "123456";
process.env.META_APP_SECRET = "meta-secret";
process.env.META_REDIRECT_URI = "http://localhost:4000/api/integrations/meta/callback";
// Keep tests independent of a developer's local .env (dotenv never overrides set keys).
process.env.META_LOGIN_CONFIG_ID = "";

const { app } = await import("../src/app.js");
const { encryptSecret, decryptSecret } = await import("../src/lib/crypto.js");
const { signState, consumeState } = await import("../src/integrations/state.js");
const { googleProvider } = await import("../src/integrations/providers/google.js");
const { metaProvider, call: metaCall } = await import("../src/integrations/providers/meta.js");
const { requestJson, ProviderError } = await import("../src/integrations/http.js");

let server;
let baseUrl;

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

/** Swaps global fetch for calls to external hosts only; the test server stays reachable. */
async function withFakeFetch(handler, fn) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, init) => (String(url).startsWith(baseUrl) ? realFetch(url, init) : handler(String(url), init));
  try {
    return await fn();
  } finally {
    globalThis.fetch = realFetch;
  }
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("encryptSecret round-trips and uses a fresh IV each time", () => {
  const a = encryptSecret("refresh-token-123");
  const b = encryptSecret("refresh-token-123");
  assert.notEqual(a, b);
  assert.equal(decryptSecret(a), "refresh-token-123");
  assert.equal(encryptSecret(""), null);
});

test("decryptSecret rejects tampered ciphertext", () => {
  const [version, iv, tag, data] = encryptSecret("secret").split(".");
  const flipped = Buffer.from(data, "base64url");
  flipped[0] ^= 0xff;
  assert.throws(() => decryptSecret([version, iv, tag, flipped.toString("base64url")].join(".")), /didekripsi/);
});

test("OAuth state is single-use and bound to its provider", () => {
  const state = signState({ businessId: "biz_1", userId: "user_1", provider: "meta" });
  assert.throws(() => consumeState(state, "google"), /state tidak valid/);
  assert.equal(consumeState(state, "meta").businessId, "biz_1");
  assert.throws(() => consumeState(state, "meta"), /sudah dipakai/);
  assert.throws(() => consumeState("garbage", "meta"), /state tidak valid/);
});

test("Google auth URL asks for offline access with the Ads scope", () => {
  const url = new URL(googleProvider.buildAuthUrl("STATE"));
  assert.equal(url.origin, "https://accounts.google.com");
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.equal(url.searchParams.get("prompt"), "consent");
  assert.match(url.searchParams.get("scope"), /auth\/adwords/);
  assert.equal(url.searchParams.get("state"), "STATE");
});

test("Meta auth URL requests ads permissions on the configured Graph version", () => {
  const url = new URL(metaProvider.buildAuthUrl("STATE"));
  assert.match(url.pathname, /^\/v\d+\.\d+\/dialog\/oauth$/);
  assert.deepEqual(url.searchParams.get("scope").split(","), ["ads_management", "ads_read", "business_management", "pages_show_list"]);
  assert.equal(url.searchParams.get("client_id"), "123456");
});

test("Meta auth URL uses the Login for Business config_id when set", async () => {
  const { config } = await import("../src/config.js");
  config.integrations.meta.loginConfigId = "987654";
  try {
    const url = new URL(metaProvider.buildAuthUrl("STATE"));
    assert.equal(url.searchParams.get("config_id"), "987654");
    assert.equal(url.searchParams.get("scope"), null);
  } finally {
    config.integrations.meta.loginConfigId = "";
  }
});

test("requestJson retries 5xx responses then succeeds", async () => {
  let calls = 0;
  const result = await withFakeFetch(
    () => (++calls === 1 ? json(503, {}) : json(200, { ok: 1 })),
    () => requestJson("meta", "https://graph.facebook.com/x"),
  );
  assert.equal(calls, 2);
  assert.deepEqual(result, { ok: 1 });
});

test("Meta token errors are flagged so the connection is marked expired", async () => {
  await withFakeFetch(
    () => json(400, { error: { message: "Error validating access token", code: 190 } }),
    async () => {
      const error = await metaCall("token", "/me").catch((e) => e);
      assert.ok(error instanceof ProviderError);
      assert.equal(error.status, 401);
      assert.equal(error.authExpired, true);
    },
  );
});

test("Meta calls include appsecret_proof", async () => {
  let seen;
  await withFakeFetch(
    (url) => {
      seen = new URL(url);
      return json(200, { id: "1", name: "Rina" });
    },
    () => metaCall("user-token", "/me", { fields: "id,name" }),
  );
  assert.match(seen.searchParams.get("appsecret_proof"), /^[a-f0-9]{64}$/);
});

test("Google requests omit the sunset developer-token header", async () => {
  let headers;
  await withFakeFetch(
    (_url, init) => {
      headers = init.headers;
      return json(200, { results: [] });
    },
    () => googleProvider.ping({ accessToken: "t", customerId: "123", loginCustomerId: "456" }),
  );
  assert.equal(headers["developer-token"], undefined);
  assert.equal(headers["login-customer-id"], "456");
  assert.equal(headers.authorization, "Bearer t");
});

test("Google test-only access errors get an actionable message", async () => {
  const body = { error: { code: 403, status: "PERMISSION_DENIED", details: [{ errors: [{ errorCode: { authorizationError: "DEVELOPER_TOKEN_NOT_APPROVED" }, message: "x" }] }] } };
  await withFakeFetch(
    () => json(403, body),
    async () => {
      const error = await googleProvider.ping({ accessToken: "t", customerId: "123" }).catch((e) => e);
      assert.equal(error.status, 403);
      assert.match(error.message, /akun test/);
    },
  );
});

test("integration endpoints require a token, except the callback", async () => {
  for (const path of ["/api/integrations", "/api/integrations/google/connect", "/api/integrations/meta/accounts"]) {
    const res = await fetch(`${baseUrl}${path}`);
    assert.equal(res.status, 401, path);
  }
});

test("callback with a bad state redirects back to the frontend with an error", async () => {
  const res = await fetch(`${baseUrl}/api/integrations/meta/callback?state=bad&code=abc`, { redirect: "manual" });
  assert.equal(res.status, 302);
  const location = new URL(res.headers.get("location"));
  assert.equal(location.origin, "http://localhost:3000");
  assert.equal(location.pathname, "/dashboard/integrations");
  assert.equal(location.searchParams.get("status"), "error");
  assert.equal(location.searchParams.get("provider"), "meta");
});

test("callback reports a cancelled consent without touching the database", async () => {
  const state = signState({ businessId: "biz_1", userId: "user_1", provider: "google" });
  const res = await fetch(`${baseUrl}/api/integrations/google/callback?state=${encodeURIComponent(state)}&error=access_denied`, { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.equal(new URL(res.headers.get("location")).searchParams.get("status"), "cancelled");
});

test("unknown provider callback redirects with an error", async () => {
  const res = await fetch(`${baseUrl}/api/integrations/tiktok/callback?state=x`, { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.equal(new URL(res.headers.get("location")).searchParams.get("status"), "error");
});
