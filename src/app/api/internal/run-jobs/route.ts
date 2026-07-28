import { runDueJobs } from "@/server/jobs";

// Internal worker entry point, invoked by scripts/worker.mjs (or an external
// cron). Guarded by JOBS_SECRET when set; in development an unset secret
// allows local calls so the worker runs with zero config.
export async function POST(request: Request): Promise<Response> {
  const secret = process.env.JOBS_SECRET;
  const provided = request.headers.get("x-jobs-secret") ?? "";
  if (secret) {
    if (provided !== secret) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }
  } else if (process.env.NODE_ENV === "production") {
    return Response.json(
      { error: "JOBS_SECRET must be configured in production" },
      { status: 503 },
    );
  }
  const summary = await runDueJobs();
  return Response.json({ ok: true, summary });
}
