import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { httpError } from "../middlewares/error.js";

const router = Router();
const planSchema = z.object({ title: z.string().trim().min(1).max(160), estimatedCost: z.number().finite().nonnegative(), estimatedRevenue: z.number().finite().nonnegative(), breakdownJson: z.unknown().default({}) });

router.get("/", async (req, res) => res.json({ ok: true, plans: await prisma.mediaPlan.findMany({ where: { businessId: req.user.businessId }, orderBy: { createdAt: "desc" } }) }));
router.post("/simulate", async (req, res) => {
  const parsed = planSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);
  const { estimatedCost, estimatedRevenue } = parsed.data;
  const plan = await prisma.mediaPlan.create({ data: { ...parsed.data, businessId: req.user.businessId, projectedProfit: estimatedRevenue - estimatedCost } });
  return res.status(201).json({ ok: true, plan });
});

export default router;
