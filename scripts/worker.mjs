#!/usr/bin/env node
// Background worker: hits the internal jobs route on an interval. Run next to
// the app server:  node scripts/worker.mjs [--once]
//   BASE_URL     app origin (default http://localhost:3000)
//   JOBS_SECRET  must match the server's JOBS_SECRET when set
//   INTERVAL_MS  polling interval (default 60000)

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const INTERVAL_MS = Number(process.env.INTERVAL_MS ?? 60_000);
const once = process.argv.includes("--once");

async function tick() {
  try {
    const response = await fetch(`${BASE_URL}/api/internal/run-jobs`, {
      method: "POST",
      headers: process.env.JOBS_SECRET
        ? { "x-jobs-secret": process.env.JOBS_SECRET }
        : {},
    });
    const body = await response.json();
    const stamp = new Date().toISOString();
    if (!response.ok) {
      console.error(`[worker ${stamp}] HTTP ${response.status}:`, body);
    } else {
      console.log(
        `[worker ${stamp}] webhooks=${body.summary.webhookDeliveriesAttempted}`,
        body.summary.tenants
          .map(
            (t) =>
              `${t.slug}(prices=${t.scheduledPricesApplied},loyalty=${t.loyaltyPointsExpired}${t.inventorySync ? `,sync=${t.inventorySync}` : ""})`,
          )
          .join(" "),
      );
    }
  } catch (error) {
    console.error(`[worker ${new Date().toISOString()}]`, error.message);
  }
}

await tick();
if (!once) {
  setInterval(tick, INTERVAL_MS);
  console.log(`[worker] polling ${BASE_URL} every ${INTERVAL_MS}ms`);
}
