import { randomUUID } from "node:crypto";

export async function publishAd({ platform, budget }) {
  return {
    externalCampaignId: `${platform}-${randomUUID()}`,
    status: "active",
    budget,
    syncedAt: new Date().toISOString(),
  };
}
