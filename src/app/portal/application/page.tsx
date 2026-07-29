import { prisma } from "@/lib/prisma";
import { requireCustomer } from "@/server/customer-context";
import { Card, ErrorNotice, buttonClass, inputClass } from "@/components/ui";
import { respondToApplicationAction } from "../actions";

export default async function ApplicationStatusPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireCustomer();
  const params = await searchParams;
  const application = await prisma.application.findFirst({
    where: { tenantId: ctx.tenant.id, applicantUserId: ctx.user.id },
    include: {
      messages: { include: { author: true }, orderBy: { createdAt: "asc" } },
    },
    orderBy: { createdAt: "desc" },
  });

  if (!application) {
    return (
      <Card>
        <p className="text-sm text-slate-600">No application on file.</p>
      </Card>
    );
  }

  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Your application</h1>
      <ErrorNotice message={params.error} />
      <Card>
        <p className="text-sm">
          Status:{" "}
          <span className="font-medium">
            {application.status.replace("_", " ").toLowerCase()}
          </span>
        </p>
      </Card>

      <Card title="Messages">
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
                {message.isStaff
                  ? `${ctx.tenant.name} team`
                  : (message.author?.name ?? "You")}{" "}
                · {message.createdAt.toISOString().slice(0, 16).replace("T", " ")}
              </div>
              <div className="whitespace-pre-wrap">{message.body}</div>
            </div>
          ))}
          {application.messages.length === 0 ? (
            <p className="text-sm text-slate-500">No messages.</p>
          ) : null}
        </div>
        {["SUBMITTED", "UNDER_REVIEW", "INFO_REQUESTED"].includes(
          application.status,
        ) ? (
          <form action={respondToApplicationAction} className="mt-4 space-y-2">
            <input
              type="hidden"
              name="applicationId"
              value={application.id}
            />
            <textarea
              name="message"
              rows={3}
              required
              placeholder="Reply to the review team…"
              className={inputClass}
            />
            <button className={buttonClass}>Send reply</button>
          </form>
        ) : null}
      </Card>
    </div>
  );
}
