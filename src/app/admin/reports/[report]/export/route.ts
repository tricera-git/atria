import { requireTenantStaff } from "@/server/context";
import { reportDef } from "@/lib/report-registry";
import { resolvePeriod, runReport } from "@/server/reports";
import { toCsv } from "@/lib/csv";

export async function GET(
  request: Request,
  context: { params: Promise<{ report: string }> },
): Promise<Response> {
  const ctx = await requireTenantStaff("reports:view");
  const { report: key } = await context.params;
  const def = reportDef(key);
  if (!def) return new Response("Unknown report", { status: 404 });
  const url = new URL(request.url);
  const period = resolvePeriod(url.searchParams.get("days") ?? undefined);
  const rows = await runReport(key, ctx.tenant.id, period);

  const csv = toCsv([
    def.columns.map((column) => column.label),
    ...rows.map((row) =>
      def.columns.map((column) => {
        const value = row[column.key];
        if (value === null || value === undefined) return "";
        if (typeof value === "number") return value.toFixed(2);
        if (typeof value === "boolean") return value ? "yes" : "no";
        return String(value);
      }),
    ),
  ]);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${key}-${period.days}d.csv"`,
    },
  });
}
