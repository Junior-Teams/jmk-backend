import assert from "node:assert/strict";
import { after, before, test } from "node:test";

process.env.AI_PROVIDER = "mock";
process.env.TRUST_PROXY = "false";
process.env.JWT_SECRET = "test-secret-for-finance";

const { app } = await import("../src/app.js");
const { recordSchema, recordUpdateSchema, recordQuerySchema, budgetSchema, budgetUpdateSchema, monthRange } = await import(
  "../src/routes/finance.js"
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

test("recordSchema defaults to draft and rejects bad amounts", () => {
  assert.equal(recordSchema.parse({ type: "income", amount: 1000, description: "Jual" }).status, "draft");
  assert.equal(recordSchema.safeParse({ type: "income", amount: 0, description: "x" }).success, false);
  assert.equal(recordSchema.safeParse({ type: "income", amount: 2e12, description: "x" }).success, false);
  assert.equal(recordSchema.safeParse({ type: "transfer", amount: 10, description: "x" }).success, false);
  assert.equal(recordSchema.safeParse({ type: "income", amount: 10, description: "   " }).success, false);
});

test("recordSchema keeps expense categories and drops them for income", () => {
  assert.equal(recordSchema.parse({ type: "expense", amount: 10, description: "Box", category: "Kemasan" }).category, "Kemasan");
  assert.equal(recordSchema.parse({ type: "income", amount: 10, description: "Jual", category: "Kemasan" }).category, null);
  assert.equal(recordSchema.parse({ type: "expense", amount: 10, description: "x" }).category, null);
  assert.equal(recordSchema.safeParse({ type: "expense", amount: 10, description: "x", category: "Liburan" }).success, false);
});

test("budgetSchema validates category, month, and limit", () => {
  assert.equal(budgetSchema.safeParse({ category: "Kemasan", month: "2027-01", limitAmount: 300000 }).success, true);
  assert.equal(budgetSchema.safeParse({ category: "Kemasan", month: "2027-13", limitAmount: 1 }).success, false);
  assert.equal(budgetSchema.safeParse({ category: "Kemasan", month: "2027-1", limitAmount: 1 }).success, false);
  assert.equal(budgetSchema.safeParse({ category: "Kemasan", month: "2027-01", limitAmount: 0 }).success, false);
  assert.equal(budgetSchema.safeParse({ category: "Hiburan", month: "2027-01", limitAmount: 1 }).success, false);
  assert.equal(budgetUpdateSchema.safeParse({}).success, false);
  assert.deepEqual(budgetUpdateSchema.parse({ note: null }), { note: null });
});

test("monthRange spans exactly one calendar month", () => {
  const { gte, lt } = monthRange("2027-12");
  assert.equal(gte.getMonth(), 11);
  assert.equal(lt.getFullYear(), 2028);
  assert.equal(lt.getMonth(), 0);
});

test("recordUpdateSchema accepts partial changes but not an empty body", () => {
  assert.deepEqual(recordUpdateSchema.parse({ status: "posted" }), { status: "posted" });
  assert.equal(recordUpdateSchema.safeParse({}).success, false);
  assert.equal(recordUpdateSchema.safeParse({ amount: -5 }).success, false);
});

test("recordQuerySchema coerces paging and validates dates", () => {
  const parsed = recordQuerySchema.parse({ page: "2", pageSize: "10", from: "2027-01-01", to: "2027-01-31" });
  assert.equal(parsed.page, 2);
  assert.equal(parsed.pageSize, 10);
  assert.equal(recordQuerySchema.parse({}).pageSize, 20);
  assert.equal(recordQuerySchema.safeParse({ pageSize: "500" }).success, false);
  assert.equal(recordQuerySchema.safeParse({ from: "01-01-2027" }).success, false);
  assert.equal(recordQuerySchema.safeParse({ from: "2027-02-01", to: "2027-01-01" }).success, false);
});

test("finance endpoints require a Bearer token", async () => {
  const routes = [
    ["GET", "/records"], ["POST", "/records"], ["PATCH", "/records/x"], ["DELETE", "/records/x"],
    ["GET", "/budgets"], ["GET", "/budgets/x"], ["POST", "/budgets"], ["PATCH", "/budgets/x"], ["DELETE", "/budgets/x"],
  ];
  for (const [method, path] of routes) {
    const res = await fetch(`${baseUrl}/api/finance${path}`, { method });
    assert.equal(res.status, 401, `${method} ${path}`);
  }
});
