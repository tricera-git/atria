import Link from "next/link";
import { requireTenantStaff } from "@/server/context";
import { REPORTS } from "@/lib/report-registry";
import { Card } from "@/components/ui";

export default async function ReportsHubPage() {
  await requireTenantStaff("reports:view");

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">Reports</h1>
        <p className="mt-1 text-[13px] text-brand-muted">
          Every report exports to CSV. Revenue counts paid orders by the date
          they were placed.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {REPORTS.map((report) => (
          <Link key={report.key} href={`/admin/reports/${report.key}`}>
            <Card className="h-full transition-colors hover:border-brand-faint">
              <p className="text-[14px] font-semibold">{report.title}</p>
              <p className="mt-1 text-[12px] text-brand-muted">
                {report.subtitle}
              </p>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
