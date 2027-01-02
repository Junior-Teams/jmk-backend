import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// Development-only seed credentials. Change these before using a shared database.
const seedAccounts = {
  admin: { email: "admin@jmk.test", password: "JmkDemoAdmin" },
  business: { email: "business@jmk.test", password: "JmkDemoBisnis" },
};

async function upsertSeedData() {
  const adminEmail = seedAccounts.admin.email;
  const adminPassword = seedAccounts.admin.password;
  const businessEmail = seedAccounts.business.email;
  const businessPassword = seedAccounts.business.password;

  const [adminPasswordHash, businessPasswordHash] = await Promise.all([
    bcrypt.hash(adminPassword, 12),
    bcrypt.hash(businessPassword, 12),
  ]);

  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: { passwordHash: adminPasswordHash, role: "ADMIN" },
    create: {
      email: adminEmail,
      passwordHash: adminPasswordHash,
      role: "ADMIN",
      businessProfile: { create: { businessName: "Admin JMK", category: "Administration" } },
    },
  });
  await prisma.businessProfile.upsert({
    where: { userId: admin.id },
    update: { businessName: "Admin JMK", category: "Administration" },
    create: { userId: admin.id, businessName: "Admin JMK", category: "Administration" },
  });

  const businessUser = await prisma.user.upsert({
    where: { email: businessEmail },
    update: { passwordHash: businessPasswordHash, role: "BUSINESS" },
    create: {
      email: businessEmail,
      passwordHash: businessPasswordHash,
      role: "BUSINESS",
      businessProfile: {
        create: { businessName: "Kedai Demo UMKM", category: "Makanan dan Minuman", isPublic: true },
      },
    },
  });
  const business = await prisma.businessProfile.upsert({
    where: { userId: businessUser.id },
    update: { businessName: "Kedai Demo UMKM", category: "Makanan dan Minuman", isPublic: true },
    create: {
      userId: businessUser.id,
      businessName: "Kedai Demo UMKM",
      category: "Makanan dan Minuman",
      isPublic: true,
    },
  });

  const flour = await prisma.rawMaterial.upsert({
    where: { id: "seed-umkm-flour" },
    update: { businessId: business.id, name: "Tepung terigu", unit: "kg", stockQty: 20, costPerUnit: 14000, minStockThreshold: 5 },
    create: { id: "seed-umkm-flour", businessId: business.id, name: "Tepung terigu", unit: "kg", stockQty: 20, costPerUnit: 14000, minStockThreshold: 5 },
  });
  const chocolate = await prisma.rawMaterial.upsert({
    where: { id: "seed-umkm-chocolate" },
    update: { businessId: business.id, name: "Cokelat", unit: "kg", stockQty: 8, costPerUnit: 65000, minStockThreshold: 2 },
    create: { id: "seed-umkm-chocolate", businessId: business.id, name: "Cokelat", unit: "kg", stockQty: 8, costPerUnit: 65000, minStockThreshold: 2 },
  });
  const product = await prisma.product.upsert({
    where: { id: "seed-umkm-brownies" },
    update: { businessId: business.id, name: "Brownies Cokelat", sellingPrice: 45000 },
    create: { id: "seed-umkm-brownies", businessId: business.id, name: "Brownies Cokelat", sellingPrice: 45000 },
  });
  await Promise.all([
    prisma.productMaterial.upsert({
      where: { productId_rawMaterialId: { productId: product.id, rawMaterialId: flour.id } },
      update: { qtyRequired: 0.25 },
      create: { productId: product.id, rawMaterialId: flour.id, qtyRequired: 0.25 },
    }),
    prisma.productMaterial.upsert({
      where: { productId_rawMaterialId: { productId: product.id, rawMaterialId: chocolate.id } },
      update: { qtyRequired: 0.15 },
      create: { productId: product.id, rawMaterialId: chocolate.id, qtyRequired: 0.15 },
    }),
  ]);

  const records = [
    { id: "seed-umkm-income", type: "income", amount: 1350000, description: "Penjualan brownies minggu ini", status: "posted", category: null },
    { id: "seed-umkm-expense", type: "expense", amount: 420000, description: "Belanja bahan baku", status: "posted", category: "Bahan baku" },
    { id: "seed-umkm-draft-expense", type: "expense", amount: 150000, description: "Estimasi biaya kemasan", status: "draft", category: "Kemasan" },
    { id: "seed-umkm-packaging", type: "expense", amount: 260000, description: "Box brownies dan stiker label", status: "posted", category: "Kemasan" },
    { id: "seed-umkm-ads-spend", type: "expense", amount: 230000, description: "Biaya iklan Google Ads minggu ini", status: "posted", category: "Iklan & promosi" },
  ];
  for (const record of records) {
    await prisma.financialRecord.upsert({
      where: { id: record.id },
      update: { ...record, businessId: business.id, createdByAgent: false },
      create: { ...record, businessId: business.id, createdByAgent: false },
    });
  }

  // Budgets for the current month: one safe, one close to the limit, one over it.
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const budgets = [
    { id: "seed-budget-materials", category: "Bahan baku", limitAmount: 1500000, note: "Tepung, cokelat, telur, dan mentega." },
    { id: "seed-budget-packaging", category: "Kemasan", limitAmount: 300000, note: "Box dan stiker untuk 200 porsi." },
    { id: "seed-budget-ads", category: "Iklan & promosi", limitAmount: 200000, note: "Plafon iklan bulanan yang dipakai agen." },
  ];
  for (const budget of budgets) {
    await prisma.budget.upsert({
      where: { id: budget.id },
      update: { ...budget, month, businessId: business.id },
      create: { ...budget, month, businessId: business.id },
    });
  }

  await prisma.mediaPlan.upsert({
    where: { id: "seed-umkm-media-plan" },
    update: {
      businessId: business.id,
      title: "Promosi akhir pekan",
      estimatedCost: 300000,
      estimatedRevenue: 900000,
      projectedProfit: 600000,
      breakdownJson: { ads: 200000, content: 100000, channels: ["Instagram", "WhatsApp"] },
    },
    create: {
      id: "seed-umkm-media-plan",
      businessId: business.id,
      title: "Promosi akhir pekan",
      estimatedCost: 300000,
      estimatedRevenue: 900000,
      projectedProfit: 600000,
      breakdownJson: { ads: 200000, content: 100000, channels: ["Instagram", "WhatsApp"] },
    },
  });

  const pendingCampaign = await prisma.adCampaign.upsert({
    where: { id: "seed-umkm-ad-pending" },
    update: {
      businessId: business.id,
      platform: "meta",
      budget: 200000,
      adCopy: "Brownies cokelat rumahan, dibuat segar setiap hari. Pesan untuk akhir pekan!",
      targetAudience: "Pelanggan sekitar usia 18–45 yang menyukai dessert",
      status: "pending_approval",
      externalCampaignId: null,
    },
    create: {
      id: "seed-umkm-ad-pending",
      businessId: business.id,
      platform: "meta",
      budget: 200000,
      adCopy: "Brownies cokelat rumahan, dibuat segar setiap hari. Pesan untuk akhir pekan!",
      targetAudience: "Pelanggan sekitar usia 18–45 yang menyukai dessert",
      status: "pending_approval",
    },
  });
  await prisma.adCampaign.upsert({
    where: { id: "seed-umkm-ad-active" },
    update: {
      businessId: business.id,
      platform: "google",
      budget: 150000,
      adCopy: "Coba brownies cokelat Kedai Demo. Pesan mudah lewat WhatsApp.",
      targetAudience: "Pencari bakery dan dessert di area sekitar",
      status: "active",
      externalCampaignId: "seed-google-campaign-001",
    },
    create: {
      id: "seed-umkm-ad-active",
      businessId: business.id,
      platform: "google",
      budget: 150000,
      adCopy: "Coba brownies cokelat Kedai Demo. Pesan mudah lewat WhatsApp.",
      targetAudience: "Pencari bakery dan dessert di area sekitar",
      status: "active",
      externalCampaignId: "seed-google-campaign-001",
    },
  });

  const approvals = [
    {
      id: "seed-approval-publish-ad",
      agentTaskName: "publish_ad_campaign",
      actionType: "PUBLISH_AD",
      payloadJson: { campaignId: pendingCampaign.id },
      reasoning: "Kampanye sudah disiapkan dan menunggu persetujuan pemilik usaha sebelum dipublikasikan.",
    },
    {
      id: "seed-approval-save-plan",
      agentTaskName: "save_media_plan",
      actionType: "SAVE_MEDIA_PLAN",
      payloadJson: {
        title: "Paket promosi bulan depan",
        estimatedCost: 500000,
        estimatedRevenue: 1400000,
        breakdownJson: { ads: 350000, content: 150000 },
      },
      reasoning: "Rencana ini memperkirakan laba positif dan menunggu persetujuan untuk disimpan.",
    },
    {
      id: "seed-approval-post-expense",
      agentTaskName: "post_expense",
      actionType: "POST_EXPENSE",
      payloadJson: { amount: 180000, description: "Pembelian kemasan tambahan" },
      reasoning: "Pengeluaran bahan pendukung perlu disetujui sebelum masuk ke pembukuan.",
    },
  ];
  for (const approval of approvals) {
    await prisma.agentApproval.upsert({
      where: { id: approval.id },
      update: { ...approval, businessId: business.id, status: "pending", approvedAt: null },
      create: { ...approval, businessId: business.id, status: "pending" },
    });
  }

  console.log(`Seed complete: admin ${adminEmail}, business ${businessEmail}`);
  console.log("Demo records include inventory, products, finance, planner, ads, and all three pending approval actions.");
}

try {
  await upsertSeedData();
} catch (error) {
  console.error("Database seed failed:", error.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
