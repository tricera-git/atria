import Link from "next/link";
import { notFound } from "next/navigation";
import { requireTenantStaff } from "@/server/context";
import { reportDef } from "@/lib/report-registry";
import {
  resolvePeriod,
  runReport,
  salesOverview,
} from "@/server/reports";
import { Sparkline } from "@/components/sparkline";
import {
  Card,
  StatusBadge,
  secondaryButtonClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";

const PERIODS = [7, 30, 90, 365];

function fmt(value: unknown, kind?: string): string {
  if (value === null || value === undefined || value === "") return "—";
  switch (kind) {
    case "money":
      return Number(value).toLocaleString("en-US", {
        style: "currency",
        currency: "USD",
      });
    case "num":
      return Number(value).toLocaleString("en-US", {
        maximumFractionDigits: 1,
      });
    case "pct":
      return `${Number(value).toFixed(0)}%`;
    default:
      return String(value);
  }
}

export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ report: string }>;
  searchParams: Promise<{ days?: string }>;
}) {
  const ctx = await requireTenantStaff("reports:view");
  const { report: key } = await params;
  const def = reportDef(key);
  if (!def) notFound();
  const query = await searchParams;
  const period = resolvePeriod(query.days);
  const rows = await runReport(key, ctx.tenant.id, period);

  // Sales overview gets the comparison hero + chart on top of the table
  const overview =
    key === "sales-overview"
      ? await salesOverview(ctx.tenant.id, period)
      : null;
  const delta =
    overview && overview.previous.revenue > 0
      ? ((overview.totals.revenue - overview.previous.revenue) /
          overview.previous.revenue) *
        100
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-faint">
            <Link href="/admin/reports" className="hover:underline">
              Reports
            </Link>
          </p>
          <h1 className="text-[22px] font-bold tracking-tight">{def.title}</h1>
          <p className="mt-0.5 text-[13px] text-brand-muted">{def.subtitle}</p>
        </div>
        <div className="flex items-center gap-3">
          {!def.periodless ? (
            <nav className="flex overflow-hidden rounded-md border border-brand-line text-[12px]">
              {PERIODS.map((days) => (
                <Link
                  key={days}
                  href={`/admin/reports/${key}?days=${days}`}
                  className={`px-3 py-1.5 ${
                    period.days === days
                      ? "bg-brand-ink text-white"
                      : "text-brand-muted hover:bg-gray-50"
                  }`}
                >
                  {days}d
                </Link>
              ))}
            </nav>
          ) : null}
          <a
            href={`/admin/reports/${key}/export?days=${period.days}`}
            className={secondaryButtonClass}
            download
          >
            Export CSV
          </a>
        </div>
      </div>

      {overview ? (
        <div className="grid gap-6 md:grid-cols-3">
          <div className="rounded-xl border border-brand-line bg-white p-5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
              Revenue ({period.days}d)
            </p>
            <div className="mt-1.5 flex items-center gap-2">
              <p className="tnum text-[24px] font-bold">
                {fmt(overview.totals.revenue, "money")}
              </p>
              {delta !== null ? (
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                    delta >= 0
                      ? "bg-emerald-50 text-brand-green"
                      : "bg-red-50 text-brand-red"
                  }`}
                >
                  {delta >= 0 ? "▲" : "▼"} {Math.abs(delta).toFixed(1)}%
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-[11px] text-brand-faint">
              vs {fmt(overview.previous.revenue, "money")} previous period
            </p>
          </div>
          <div className="rounded-xl border border-brand-line bg-white p-5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
              Orders
            </p>
            <p className="tnum mt-1.5 text-[24px] font-bold">
              {overview.totals.orders}
            </p>
            <p className="mt-1 text-[11px] text-brand-faint">
              vs {overview.previous.orders} previous period
            </p>
          </div>
          <div className="rounded-xl border border-brand-line bg-white p-5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
              Avg order value
            </p>
            <p className="tnum mt-1.5 text-[24px] font-bold">
              {fmt(overview.totals.aov, "money")}
            </p>
            <div className="mt-2">
              <Sparkline
                data={overview.rows.map((row) => row.revenue)}
                color="#2563eb"
              />
            </div>
          </div>
        </div>
      ) : null}

      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              {def.columns.map((column) => (
                <th
                  key={column.key}
                  className={`${thClass} ${column.kind && column.kind !== "text" ? "text-right" : ""}`}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                {def.columns.map((column) => {
                  const value = row[column.key];
                  const isStatus = column.key === "status";
                  return (
                    <td
                      key={column.key}
                      className={`${tdClass} ${
                        column.kind && column.kind !== "text"
                          ? "tnum text-right"
                          : ""
                      }`}
                    >
                      {isStatus && typeof value === "string" ? (
                        <StatusBadge status={value.replace(/_/g, " ")} />
                      ) : column.key === "customer" && row.orgId ? (
                        <Link
                          href={`/admin/customers/${String(row.orgId)}`}
                          className="font-medium hover:underline"
                        >
                          {String(value)}
                        </Link>
                      ) : column.key === "activated" ? (
                        <StatusBadge status={value ? "activated" : "pending"} />
                      ) : (
                        fmt(value, column.kind)
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={def.columns.length}
                  className={`${tdClass} text-brand-muted`}
                >
                  No data for this period.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
