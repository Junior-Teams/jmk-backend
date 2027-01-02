import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import jwt from "jsonwebtoken";

process.env.AI_PROVIDER = "mock";
process.env.TRUST_PROXY = "false";
process.env.JWT_SECRET = "test-secret-for-auth";

const { app } = await import("../src/app.js");
const { isProfileComplete, serializeAuthUser, PLACEHOLDER_BUSINESS_NAME, PLACEHOLDER_CATEGORY } = await import(
  "../src/routes/auth.js"
);

let server;
let baseUrl;

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

test("isProfileComplete flags the Google sign-up placeholder profile", () => {
  assert.equal(isProfileComplete({ businessName: PLACEHOLDER_BUSINESS_NAME, category: PLACEHOLDER_CATEGORY }), false);
  assert.equal(isProfileComplete({ businessName: "Kedai Senja", category: "Jasa" }), true);
  assert.equal(isProfileComplete({ businessName: "Kedai Senja", category: "  " }), false);
  assert.equal(isProfileComplete(null), false);
});

test("serializeAuthUser never exposes the password hash and adds profileComplete", () => {
  const user = serializeAuthUser({
    id: "u1",
    email: "a@b.co",
    role: "BUSINESS",
    passwordHash: "$2a$12$secret",
    businessProfile: { businessName: "Kedai", category: "Jasa" },
  });
  assert.equal("passwordHash" in user, false);
  assert.equal(user.profileComplete, true);
  assert.deepEqual(Object.keys(user).sort(), ["businessProfile", "email", "id", "profileComplete", "role"]);
});

test("GET /api/auth/me requires a valid Bearer token", async () => {
  const missing = await fetch(`${baseUrl}/api/auth/me`);
  assert.equal(missing.status, 401);
  assert.equal((await missing.json()).ok, false);

  const forged = jwt.sign({ userId: "u1", role: "BUSINESS" }, "wrong-secret");
  const invalid = await fetch(`${baseUrl}/api/auth/me`, { headers: { authorization: `Bearer ${forged}` } });
  assert.equal(invalid.status, 401);
});

test("PUT /api/auth/profile/setup requires a Bearer token", async () => {
  const res = await fetch(`${baseUrl}/api/auth/profile/setup`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ businessName: "Kedai", category: "Jasa" }),
  });
  assert.equal(res.status, 401);
});
