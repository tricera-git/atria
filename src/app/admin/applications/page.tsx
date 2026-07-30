import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantStaffAny } from "@/server/context";
import {
  Card,
  StatusBadge,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import type { ApplicationStatus } from "@/generated/prisma/client";

const FILTERS: { key: string; label: string; statuses: ApplicationStatus[] }[] =
  [
    {
      key: "open",
      label: "Open",
      statuses: ["SUBMITTED", "UNDER_REVIEW", "INFO_REQUESTED"],
    },
    { key: "approved", label: "Approved", statuses: ["APPROVED"] },
    { key: "declined", label: "Declined", statuses: ["DECLINED"] },
  ];

export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const ctx = await requireTenantStaffAny("customers:approve", "customers:manage");
  const params = await searchParams;
  const filter = FILTERS.find((f) => f.key === params.filter) ?? FILTERS[0];
  const applications = await prisma.application.findMany({
    where: { tenantId: ctx.tenant.id, status: { in: filter.statuses } },
    orderBy: { submittedAt: "desc" },
    take: 100,
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <h1 className="text-[22px] font-bold tracking-tight">Applications</h1>
        <nav className="flex gap-2">
          {FILTERS.map((f) => (
            <Link
              key={f.key}
              href={`/admin/applications?filter=${f.key}`}
              className={`rounded-full px-3 py-1 text-sm ${
                f.key === filter.key
                  ? "bg-slate-900 text-white"
                  : "border border-slate-300 text-slate-600 hover:bg-slate-100"
              }`}
            >
              {f.label}
            </Link>
          ))}
        </nav>
      </div>

      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Business</th>
              <th className={thClass}>Email</th>
              <th className={thClass}>Submitted</th>
              <th className={thClass}>Status</th>
            </tr>
          </thead>
          <tbody>
            {applications.map((application) => (
              <tr key={application.id}>
                <td className={tdClass}>
                  <Link
                    href={`/admin/applications/${application.id}`}
                    className="font-medium underline"
                  >
                    {application.displayName}
                  </Link>
                </td>
                <td className={tdClass}>{application.email}</td>
                <td className={`${tdClass} text-slate-500`}>
                  {application.submittedAt.toISOString().slice(0, 10)}
                </td>
                <td className={tdClass}>
                  <StatusBadge
                    status={application.status.replace("_", " ")}
                  />
                </td>
              </tr>
            ))}
            {applications.length === 0 ? (
              <tr>
                <td colSpan={4} className={`${tdClass} text-slate-500`}>
                  No {filter.label.toLowerCase()} applications.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
