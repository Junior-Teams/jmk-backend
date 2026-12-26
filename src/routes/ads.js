import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { httpError } from "../middlewares/error.js";

const router = Router();
const adSchema = z.object({ platform: z.enum(["meta", "google"]), budget: z.number().finite().positive(), adCopy: z.string().trim().min(1).max(2000), targetAudience: z.string().trim().min(1).max(500), reasoning: z.string().trim().min(1).max(2000).default("Menunggu persetujuan pemilik usaha.") });

router.get("/", async (req, res) => res.json({ ok: true, campaigns: await prisma.adCampaign.findMany({ where: { businessId: req.user.businessId }, orderBy: { createdAt: "desc" } }) }));
router.post("/", async (req, res) => {
  const parsed = adSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);
  const { reasoning, ...campaignData } = parsed.data;
  const result = await prisma.$transaction(async (tx) => {
    const campaign = await tx.adCampaign.create({ data: { ...campaignData, businessId: req.user.businessId, status: "pending_approval" } });
    const approval = await tx.agentApproval.create({ data: { businessId: req.user.businessId, agentTaskName: "publish_ad_campaign", actionType: "PUBLISH_AD", payloadJson: { campaignId: campaign.id }, reasoning } });
    return { campaign, approval };
  });
  return res.status(201).json({ ok: true, ...result });
});

export default router;
