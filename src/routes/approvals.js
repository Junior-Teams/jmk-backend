import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { httpError } from "../middlewares/error.js";
import { publishAd } from "../services/adPlatform.js";

const router = Router();
const decisionSchema = z.object({ decision: z.enum(["approve", "reject"]) });
const listSchema = z.object({
  status: z.enum(["pending", "approved", "rejected", "all"]).default("pending"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** Attaches the ad campaign to PUBLISH_AD approvals so the UI can show what gets published. */
async function withCampaigns(approvals, businessId) {
  const ids = [...new Set(approvals.filter((a) => a.actionType === "PUBLISH_AD").map((a) => a.payloadJson?.campaignId).filter(Boolean))];
  if (!ids.length) return approvals.map((approval) => ({ ...approval, campaign: null }));
  const campaigns = await prisma.adCampaign.findMany({ where: { id: { in: ids }, businessId } });
  const byId = new Map(campaigns.map((campaign) => [campaign.id, campaign]));
  return approvals.map((approval) => ({ ...approval, campaign: byId.get(approval.payloadJson?.campaignId) ?? null }));
}

async function listApprovals(businessId, { status, limit }) {
  const approvals = await prisma.agentApproval.findMany({
    where: { businessId, ...(status === "all" ? {} : { status }) },
    // Pending: oldest first (queue). History: newest decision first.
    orderBy: status === "pending" ? { createdAt: "asc" } : [{ approvedAt: "desc" }, { createdAt: "desc" }],
    take: limit,
  });
  return withCampaigns(approvals, businessId);
}

// GET /api/approvals?status=pending|approved|rejected|all&limit=50
router.get("/", async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);
  return res.json({ ok: true, approvals: await listApprovals(req.user.businessId, parsed.data) });
});

router.get("/pending", async (req, res) =>
  res.json({ ok: true, approvals: await listApprovals(req.user.businessId, { status: "pending", limit: 100 }) })
);
router.post("/:id/decision", async (req, res) => {
  const parsed = decisionSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);
  const approval = await prisma.agentApproval.findFirst({ where: { id: req.params.id, businessId: req.user.businessId } });
  if (!approval) throw httpError(404, "Persetujuan tidak ditemukan.");
  if (approval.status !== "pending") throw httpError(409, "Persetujuan ini sudah diputuskan.");
  if (parsed.data.decision === "reject") {
    const rejected = await prisma.$transaction(async (tx) => {
      const result = await tx.agentApproval.updateMany({ where: { id: approval.id, status: "pending" }, data: { status: "rejected" } });
      if (!result.count) throw httpError(409, "Persetujuan ini sudah diputuskan.");
      if (approval.actionType === "PUBLISH_AD" && approval.payloadJson?.campaignId) {
        await tx.adCampaign.updateMany({ where: { id: approval.payloadJson.campaignId, businessId: req.user.businessId }, data: { status: "rejected" } });
      }
      return tx.agentApproval.findUnique({ where: { id: approval.id } });
    });
    return res.json({ ok: true, approval: rejected });
  }

  let actionResult;
  const payload = approval.payloadJson;
  if (approval.actionType === "PUBLISH_AD") {
    const campaign = await prisma.adCampaign.findFirst({ where: { id: payload?.campaignId, businessId: req.user.businessId } });
    if (!campaign) throw httpError(404, "Kampanye iklan terkait tidak ditemukan.");
    if (campaign.status !== "pending_approval") throw httpError(409, "Kampanye iklan tidak menunggu persetujuan.");
    actionResult = await publishAd(campaign);
    await prisma.adCampaign.update({ where: { id: campaign.id }, data: { status: "active", externalCampaignId: actionResult.externalCampaignId } });
  } else if (approval.actionType === "SAVE_MEDIA_PLAN") {
    const data = z.object({ title: z.string().min(1), estimatedCost: z.number().nonnegative(), estimatedRevenue: z.number().nonnegative(), breakdownJson: z.unknown().default({}) }).safeParse(payload);
    if (!data.success) throw httpError(400, "Payload rencana media tidak valid.");
    actionResult = await prisma.mediaPlan.create({ data: { ...data.data, businessId: req.user.businessId, projectedProfit: data.data.estimatedRevenue - data.data.estimatedCost } });
  } else if (approval.actionType === "POST_EXPENSE") {
    const data = z.object({ amount: z.number().positive(), description: z.string().min(1) }).safeParse(payload);
    if (!data.success) throw httpError(400, "Payload pengeluaran tidak valid.");
    actionResult = await prisma.financialRecord.create({ data: { businessId: req.user.businessId, type: "expense", amount: data.data.amount, description: data.data.description, status: "posted", createdByAgent: true } });
  } else {
    throw httpError(400, "Jenis aksi persetujuan tidak didukung.");
  }

  const completed = await prisma.agentApproval.updateMany({ where: { id: approval.id, status: "pending" }, data: { status: "approved", approvedAt: new Date() } });
  if (!completed.count) throw httpError(409, "Persetujuan ini sudah diputuskan.");
  return res.json({ ok: true, approval: await prisma.agentApproval.findUnique({ where: { id: approval.id } }), actionResult });
});

export default router;
