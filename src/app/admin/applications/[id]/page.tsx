import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireTenantStaffAny } from "@/server/context";
import {
  Card,
  ErrorNotice,
  StatusBadge,
  buttonClass,
  inputClass,
  secondaryButtonClass,
} from "@/components/ui";
import {
  approveApplicationAction,
  declineApplicationAction,
  requestInfoAction,
} from "../../customers/actions";

export default async function ApplicationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaffAny("customers:approve", "customers:manage");
  const { id } = await params;
  const query = await searchParams;
  const application = await prisma.application.findFirst({
    where: { id, tenantId: ctx.tenant.id },
    include: {
      decidedBy: true,
      messages: { include: { author: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!application) notFound();

  const canApprove = ctx.can("customers:approve");
  const isOpen = ["SUBMITTED", "UNDER_REVIEW", "INFO_REQUESTED"].includes(
    application.status,
  );
  const data = (application.data ?? {}) as Record<string, unknown>;

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-center gap-3">
        <h1 className="text-[22px] font-bold tracking-tight">{application.displayName}</h1>
        <StatusBadge status={application.status.replace("_", " ")} />
      </div>
      <ErrorNotice message={query.error} />
      {application.decidedBy ? (
        <p className="text-sm text-slate-600">
          Decided by {application.decidedBy.name} on{" "}
          {application.decidedAt?.toISOString().slice(0, 10)}
          {application.declineReason
            ? ` — reason: ${application.declineReason}`
            : ""}
          {application.customerOrgId ? (
            <>
              {" · "}
              <Link
                href={`/admin/customers/${application.customerOrgId}`}
                className="underline"
              >
                View customer
              </Link>
            </>
          ) : null}
        </p>
      ) : null}

      <Card title="Submitted data">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-500">
              Email
            </dt>
            <dd>{application.email}</dd>
          </div>
          {Object.entries(data).map(([key, value]) => (
            <div key={key}>
              <dt className="text-xs uppercase tracking-wide text-slate-500">
                {key.replace(/_/g, " ")}
              </dt>
              <dd className="text-slate-800">
                {Array.isArray(value)
                  ? value.join(", ")
                  : value === true
                    ? "Yes"
                    : String(value)}
              </dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card title="Message thread">
        <div className="space-y-3">
          {application.messages.map((message) => (
            <div
              key={message.id}
              className={`rounded-md border p-3 text-sm ${
                message.isStaff
                  ? "border-slate-200 bg-slate-50"
                  : "border-emerald-100 bg-emerald-50"
              }`}
            >
              <div className="mb-1 text-xs text-slate-500">
                {message.author?.name ?? (message.isStaff ? "Staff" : "Applicant")}{" "}
                · {message.createdAt.toISOString().slice(0, 16).replace("T", " ")}
              </div>
              <div className="whitespace-pre-wrap">{message.body}</div>
            </div>
          ))}
          {application.messages.length === 0 ? (
            <p className="text-sm text-slate-500">No messages.</p>
          ) : null}
        </div>
        {isOpen && canApprove ? (
          <form action={requestInfoAction} className="mt-4 space-y-2">
            <input type="hidden" name="applicationId" value={application.id} />
            <textarea
              name="message"
              rows={2}
              required
              placeholder="Ask the applicant for more information…"
              className={inputClass}
            />
            <button className={secondaryButtonClass}>
              Request information
            </button>
          </form>
        ) : null}
      </Card>

      {isOpen && canApprove ? (
        <Card title="Decision">
          <div className="flex flex-wrap items-start gap-6">
            <form action={approveApplicationAction}>
              <input
                type="hidden"
                name="applicationId"
                value={application.id}
              />
              <button className={buttonClass}>
                Approve &amp; create customer
              </button>
            </form>
            <form action={declineApplicationAction} className="flex gap-2">
              <input
                type="hidden"
                name="applicationId"
                value={application.id}
              />
              <input
                name="reason"
                placeholder="Decline reason (optional)"
                className={inputClass}
              />
              <button className={`${secondaryButtonClass} whitespace-nowrap`}>
                Decline
              </button>
            </form>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
