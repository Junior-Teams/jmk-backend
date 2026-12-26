import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { httpError } from "../middlewares/error.js";

const router = Router();
const materialSchema = z.object({ name: z.string().trim().min(1).max(120), unit: z.string().trim().min(1).max(32), stockQty: z.number().finite().nonnegative().default(0), costPerUnit: z.number().finite().nonnegative().default(0), minStockThreshold: z.number().finite().nonnegative().default(0) });
const productSchema = z.object({ name: z.string().trim().min(1).max(120), sellingPrice: z.number().finite().nonnegative(), materials: z.array(z.object({ rawMaterialId: z.string().min(1), qtyRequired: z.number().finite().positive() })).default([]) });

router.get("/materials", async (req, res) => res.json({ ok: true, materials: await prisma.rawMaterial.findMany({ where: { businessId: req.user.businessId }, orderBy: { name: "asc" } }) }));
router.post("/materials", async (req, res) => {
  const parsed = materialSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);
  const material = await prisma.rawMaterial.create({ data: { ...parsed.data, businessId: req.user.businessId } });
  return res.status(201).json({ ok: true, material });
});
router.put("/materials/:id", async (req, res) => {
  const parsed = materialSchema.partial().safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) throw httpError(400, parsed.success ? "Minimal satu field harus diisi." : parsed.error.issues[0].message);
  const result = await prisma.rawMaterial.updateMany({ where: { id: req.params.id, businessId: req.user.businessId }, data: parsed.data });
  if (!result.count) throw httpError(404, "Bahan baku tidak ditemukan.");
  return res.json({ ok: true, material: await prisma.rawMaterial.findUnique({ where: { id: req.params.id } }) });
});
router.delete("/materials/:id", async (req, res) => {
  const result = await prisma.rawMaterial.deleteMany({ where: { id: req.params.id, businessId: req.user.businessId } });
  if (!result.count) throw httpError(404, "Bahan baku tidak ditemukan.");
  return res.json({ ok: true });
});
router.get("/products", async (req, res) => res.json({ ok: true, products: await prisma.product.findMany({ where: { businessId: req.user.businessId }, include: { materials: { include: { rawMaterial: true } } }, orderBy: { name: "asc" } }) }));
router.post("/products", async (req, res) => {
  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);
  const { materials, ...data } = parsed.data;
  const ids = [...new Set(materials.map((material) => material.rawMaterialId))];
  const ownedCount = ids.length ? await prisma.rawMaterial.count({ where: { businessId: req.user.businessId, id: { in: ids } } }) : 0;
  if (ownedCount !== ids.length) throw httpError(400, "Semua bahan baku harus berasal dari usaha ini.");
  const product = await prisma.product.create({ data: { ...data, businessId: req.user.businessId, materials: { create: materials.map(({ rawMaterialId, qtyRequired }) => ({ qtyRequired, rawMaterial: { connect: { id: rawMaterialId } } })) } }, include: { materials: true } });
  return res.status(201).json({ ok: true, product });
});

export default router;
