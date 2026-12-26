import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { httpError } from "../middlewares/error.js";

const router = Router();
const recordSchema = z.object({ type: z.enum(["income", "expense"]), amount: z.number().finite().positive(), description: z.string().trim().min(1).max(500), status: z.enum(["draft", "posted"]).default("draft") });

router.get("/records", async (req, res) => {
  const where = { businessId: req.user.businessId };
  const [records, posted] = await Promise.all([
    prisma.financialRecord.findMany({ where, orderBy: { createdAt: "desc" } }),
    prisma.financialRecord.findMany({ where: { ...where, status: "posted" }, select: { type: true, amount: true } }),
  ]);
  const income = posted.filter((record) => record.type === "income").reduce((sum, record) => sum + record.amount, 0);
  const expense = posted.filter((record) => record.type === "expense").reduce((sum, record) => sum + record.amount, 0);
  return res.json({ ok: true, records, summary: { income, expense, profit: income - expense } });
});
router.post("/records", async (req, res) => {
  const parsed = recordSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);
  const record = await prisma.financialRecord.create({ data: { ...parsed.data, businessId: req.user.businessId } });
  return res.status(201).json({ ok: true, record });
});
router.delete("/records/:id", async (req, res) => {
  const result = await prisma.financialRecord.deleteMany({ where: { id: req.params.id, businessId: req.user.businessId } });
  if (!result.count) throw httpError(404, "Catatan keuangan tidak ditemukan.");
  return res.json({ ok: true });
});

export default router;
