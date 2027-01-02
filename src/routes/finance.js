import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { httpError } from "../middlewares/error.js";

const router = Router();

const MAX_AMOUNT = 1_000_000_000_000; // Rp1 triliun, guards against typos

// Expense categories shared by transactions and budgets (PRD: anggaran per kategori).
export const EXPENSE_CATEGORIES = [
  "Bahan baku",
  "Kemasan",
  "Iklan & promosi",
  "Gaji & upah",
  "Sewa & utilitas",
  "Transportasi",
  "Operasional",
  "Lainnya",
];

const category = z.enum(EXPENSE_CATEGORIES, { error: "Kategori tidak dikenal." });
const amount = z.number().finite().positive().max(MAX_AMOUNT);

const recordFields = {
  type: z.enum(["income", "expense"]),
  amount,
  description: z.string().trim().min(1).max(500),
  category: category.nullable(),
  status: z.enum(["draft", "posted"]),
};

/** Income never carries a category; an expense without one is stored as null. */
function normaliseCategory(record) {
  return record.type === "income" ? { ...record, category: null } : record;
}

export const recordSchema = z
  .object({ ...recordFields, category: recordFields.category.optional().default(null), status: recordFields.status.default("draft") })
  .transform(normaliseCategory);

export const recordUpdateSchema = z
  .object(recordFields)
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Tidak ada perubahan yang dikirim.");

const dateParam = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD.")
  .optional();

const monthParam = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Format bulan harus YYYY-MM.");

export const recordQuerySchema = z
  .object({
    type: z.enum(["income", "expense"]).optional(),
    status: z.enum(["draft", "posted"]).optional(),
    category: category.optional(),
    q: z.string().trim().max(100).optional(),
    from: dateParam,
    to: dateParam,
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine((value) => !value.from || !value.to || value.from <= value.to, "Tanggal awal harus sebelum tanggal akhir.");

export const budgetSchema = z.object({
  category,
  month: monthParam,
  limitAmount: amount,
  note: z.string().trim().max(500).nullable().optional(),
});

export const budgetUpdateSchema = budgetSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Tidak ada perubahan yang dikirim.");

/** createdAt range for from/to (inclusive days, server local time). */
function dateRange({ from, to }) {
  if (!from && !to) return undefined;
  return {
    ...(from ? { gte: new Date(`${from}T00:00:00`) } : {}),
    ...(to ? { lte: new Date(`${to}T23:59:59.999`) } : {}),
  };
}

/** createdAt range covering a "YYYY-MM" month (server local time). */
export function monthRange(month) {
  const [year, monthIndex] = month.split("-").map(Number);
  return { gte: new Date(year, monthIndex - 1, 1), lt: new Date(year, monthIndex, 1) };
}

export function currentMonth(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------------

// GET /api/finance/records?type=&status=&category=&q=&from=YYYY-MM-DD&to=YYYY-MM-DD&page=1&pageSize=20
// `summary` covers the same period (posted records only), independent of type/status/category/q.
router.get("/records", async (req, res) => {
  const parsed = recordQuerySchema.safeParse(req.query);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);
  const { type, status, category: categoryFilter, q, page, pageSize } = parsed.data;

  const createdAt = dateRange(parsed.data);
  const period = { businessId: req.user.businessId, ...(createdAt ? { createdAt } : {}) };
  const where = {
    ...period,
    ...(type ? { type } : {}),
    ...(status ? { status } : {}),
    ...(categoryFilter ? { category: categoryFilter } : {}),
    ...(q ? { description: { contains: q } } : {}),
  };

  const [records, total, totals, draftCount] = await Promise.all([
    prisma.financialRecord.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.financialRecord.count({ where }),
    prisma.financialRecord.groupBy({ by: ["type"], where: { ...period, status: "posted" }, _sum: { amount: true } }),
    prisma.financialRecord.count({ where: { ...period, status: "draft" } }),
  ]);

  const sum = (kind) => totals.find((row) => row.type === kind)?._sum.amount ?? 0;
  const income = sum("income");
  const expense = sum("expense");

  return res.json({
    ok: true,
    records,
    pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    summary: { income, expense, profit: income - expense, draftCount },
  });
});

router.get("/records/:id", async (req, res) => {
  const record = await prisma.financialRecord.findFirst({ where: { id: req.params.id, businessId: req.user.businessId } });
  if (!record) throw httpError(404, "Catatan keuangan tidak ditemukan.");
  return res.json({ ok: true, record });
});

router.post("/records", async (req, res) => {
  const parsed = recordSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);
  const record = await prisma.financialRecord.create({ data: { ...parsed.data, businessId: req.user.businessId } });
  return res.status(201).json({ ok: true, record });
});

// Partial update; also posts a draft with { "status": "posted" }.
router.patch("/records/:id", async (req, res) => {
  const parsed = recordUpdateSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);
  const where = { id: req.params.id, businessId: req.user.businessId };
  const existing = await prisma.financialRecord.findFirst({ where, select: { type: true } });
  if (!existing) throw httpError(404, "Catatan keuangan tidak ditemukan.");
  const data = normaliseCategory({ type: existing.type, ...parsed.data });
  if (!("type" in parsed.data) && !("category" in parsed.data)) delete data.category;
  if (!("type" in parsed.data)) delete data.type;
  await prisma.financialRecord.updateMany({ where, data });
  return res.json({ ok: true, record: await prisma.financialRecord.findUnique({ where: { id: req.params.id } }) });
});

router.delete("/records/:id", async (req, res) => {
  const result = await prisma.financialRecord.deleteMany({ where: { id: req.params.id, businessId: req.user.businessId } });
  if (!result.count) throw httpError(404, "Catatan keuangan tidak ditemukan.");
  return res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Budgets: monthly limit per expense category; usage = posted expenses of
// that category in that month.
// ---------------------------------------------------------------------------

router.get("/categories", (_req, res) => res.json({ ok: true, categories: EXPENSE_CATEGORIES }));

/** Posted + draft expense totals per category for one month. */
async function spendingByCategory(businessId, month) {
  const rows = await prisma.financialRecord.groupBy({
    by: ["category", "status"],
    where: { businessId, type: "expense", createdAt: monthRange(month) },
    _sum: { amount: true },
  });
  const byCategory = new Map();
  for (const row of rows) {
    const key = row.category ?? null;
    const entry = byCategory.get(key) ?? { spent: 0, draft: 0 };
    entry[row.status === "posted" ? "spent" : "draft"] += row._sum.amount ?? 0;
    byCategory.set(key, entry);
  }
  return byCategory;
}

function withUsage(budget, usage = { spent: 0, draft: 0 }) {
  const remaining = budget.limitAmount - usage.spent;
  const percent = budget.limitAmount > 0 ? (usage.spent / budget.limitAmount) * 100 : 0;
  const status = percent > 100 ? "over" : percent >= 80 ? "warning" : "ok";
  return { ...budget, spent: usage.spent, draftSpent: usage.draft, remaining, percent, status };
}

// GET /api/finance/budgets?month=YYYY-MM (default: current month)
router.get("/budgets", async (req, res) => {
  const parsed = z.object({ month: monthParam.optional() }).safeParse(req.query);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);
  const month = parsed.data.month ?? currentMonth();
  const businessId = req.user.businessId;

  const [budgets, spending] = await Promise.all([
    prisma.budget.findMany({ where: { businessId, month }, orderBy: { category: "asc" } }),
    spendingByCategory(businessId, month),
  ]);

  const items = budgets.map((budget) => withUsage(budget, spending.get(budget.category)));
  const budgeted = new Set(budgets.map((budget) => budget.category));
  const unbudgeted = [...spending.entries()]
    .filter(([key, usage]) => !budgeted.has(key) && usage.spent > 0)
    .map(([key, usage]) => ({ category: key, spent: usage.spent }))
    .sort((a, b) => b.spent - a.spent);

  const totalLimit = items.reduce((sum, item) => sum + item.limitAmount, 0);
  const totalSpent = items.reduce((sum, item) => sum + item.spent, 0);

  return res.json({
    ok: true,
    month,
    budgets: items,
    // Spending per category this month, so the UI can suggest limits.
    spending: [...spending.entries()].map(([key, usage]) => ({ category: key, ...usage })),
    unbudgeted,
    summary: {
      totalLimit,
      totalSpent,
      remaining: totalLimit - totalSpent,
      unbudgetedSpent: unbudgeted.reduce((sum, item) => sum + item.spent, 0),
      overCount: items.filter((item) => item.status === "over").length,
      warningCount: items.filter((item) => item.status === "warning").length,
    },
  });
});

// GET /api/finance/budgets/:id — budget + usage + the expenses counted against it.
router.get("/budgets/:id", async (req, res) => {
  const businessId = req.user.businessId;
  const budget = await prisma.budget.findFirst({ where: { id: req.params.id, businessId } });
  if (!budget) throw httpError(404, "Anggaran tidak ditemukan.");

  const where = { businessId, type: "expense", category: budget.category, createdAt: monthRange(budget.month) };
  const [spending, records] = await Promise.all([
    spendingByCategory(businessId, budget.month),
    prisma.financialRecord.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50 }),
  ]);

  return res.json({ ok: true, budget: withUsage(budget, spending.get(budget.category)), records });
});

router.post("/budgets", async (req, res) => {
  const parsed = budgetSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);
  try {
    const budget = await prisma.budget.create({ data: { ...parsed.data, businessId: req.user.businessId } });
    return res.status(201).json({ ok: true, budget: withUsage(budget) });
  } catch (error) {
    if (error?.code === "P2002") throw httpError(409, "Anggaran untuk kategori dan bulan ini sudah ada.");
    throw error;
  }
});

router.patch("/budgets/:id", async (req, res) => {
  const parsed = budgetUpdateSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);
  try {
    const result = await prisma.budget.updateMany({ where: { id: req.params.id, businessId: req.user.businessId }, data: parsed.data });
    if (!result.count) throw httpError(404, "Anggaran tidak ditemukan.");
  } catch (error) {
    if (error?.code === "P2002") throw httpError(409, "Anggaran untuk kategori dan bulan ini sudah ada.");
    throw error;
  }
  return res.json({ ok: true, budget: await prisma.budget.findUnique({ where: { id: req.params.id } }) });
});

router.delete("/budgets/:id", async (req, res) => {
  const result = await prisma.budget.deleteMany({ where: { id: req.params.id, businessId: req.user.businessId } });
  if (!result.count) throw httpError(404, "Anggaran tidak ditemukan.");
  return res.json({ ok: true });
});

export default router;
