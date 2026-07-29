import { prisma } from "@/lib/prisma";
import { attemptDueDeliveries } from "@/server/webhooks";
import { applyDueScheduledPriceChanges } from "@/server/pricing-admin";
import { expireLoyaltyPoints } from "@/server/loyalty";
import { runInventorySync, getInventorySyncConfig } from "@/server/inventory-sync";
import { runTimeBasedAutomations } from "@/server/automation";

// Background job runner (Phase H). Everything here is idempotent and safe to
// run on any cadence; scripts/worker.mjs invokes it via the internal route.
// The lazy in-request fallbacks (pricing screen) remain as belt-and-braces.

export interface JobsSummary {
  webhookDeliveriesAttempted: number;
  tenants: {
    slug: string;
    scheduledPricesApplied: number;
    loyaltyPointsExpired: number;
    inventorySync?: string;
  }[];
}

export async function runDueJobs(): Promise<JobsSummary> {
  // Heartbeat for the system-health screen: proves the worker is alive even
  // when every job is a no-op.
  await prisma.systemHeartbeat.upsert({
    where: { key: "worker" },
    update: { at: new Date() },
    create: { key: "worker" },
  });
  const webhookDeliveriesAttempted = await attemptDueDeliveries(50);

  const tenants = await prisma.tenant.findMany({ where: { status: "ACTIVE" } });
  const results: JobsSummary["tenants"] = [];
  for (const tenant of tenants) {
    const entry: JobsSummary["tenants"][number] = {
      slug: tenant.slug,
      scheduledPricesApplied: 0,
      loyaltyPointsExpired: 0,
    };
    try {
      entry.scheduledPricesApplied = await applyDueScheduledPriceChanges(
        tenant.id,
        null,
      );
    } catch (error) {
      console.error(`[jobs] scheduled prices ${tenant.slug}:`, error);
    }
    try {
      entry.loyaltyPointsExpired = await expireLoyaltyPoints(tenant.id);
    } catch (error) {
      console.error(`[jobs] loyalty expiry ${tenant.slug}:`, error);
    }
    try {
      const config = await getInventorySyncConfig(tenant.id);
      if (
        config?.mode === "EXTERNAL" &&
        config.feedUrl &&
        (!config.lastRunAt ||
          config.lastRunAt.getTime() <
            Date.now() - config.intervalMinutes * 60_000)
      ) {
        const sync = await runInventorySync(tenant.id, "scheduled", null);
        entry.inventorySync = `${sync.status} (${sync.updated} updated)`;
      }
    } catch (error) {
      console.error(`[jobs] inventory sync ${tenant.slug}:`, error);
    }
    try {
      await runTimeBasedAutomations(tenant.id);
    } catch (error) {
      console.error(`[jobs] time-based automations ${tenant.slug}:`, error);
    }
    results.push(entry);
  }
  return { webhookDeliveriesAttempted, tenants: results };
}
