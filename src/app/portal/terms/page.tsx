import { prisma } from "@/lib/prisma";
import { requireCustomer } from "@/server/customer-context";
import { activeTermsVersion } from "@/server/terms";
import { Card, buttonClass } from "@/components/ui";
import { acceptTermsAction } from "../actions";

export default async function TermsPage({
  searchParams,
}: {
  searchParams: Promise<{ accepted?: string }>;
}) {
  const ctx = await requireCustomer();
  const params = await searchParams;
  const version = await activeTermsVersion(ctx.tenant.id);
  const acceptance = version
    ? await prisma.termsAcceptance.findFirst({
        where: {
          termsVersionId: version.id,
          customerOrgId: ctx.organization.id,
        },
        include: { user: true },
        orderBy: { acceptedAt: "asc" },
      })
    : null;

  return (
    <div className="space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Terms &amp; Conditions</h1>
      {params.accepted ? (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          Terms accepted — thank you.
        </div>
      ) : null}

      {!version ? (
        <Card>
          <p className="text-sm text-slate-600">
            No terms have been published yet.
          </p>
        </Card>
      ) : (
        <>
          <Card title={`Version ${version.version}`}>
            <div className="max-h-96 overflow-y-auto whitespace-pre-wrap text-sm text-slate-700">
              {version.content}
            </div>
          </Card>
          {acceptance ? (
            <p className="text-sm text-slate-600">
              Accepted for {ctx.organization.legalName} by{" "}
              {acceptance.user.name} on{" "}
              {acceptance.acceptedAt.toISOString().slice(0, 10)}.
            </p>
          ) : (
            <form action={acceptTermsAction}>
              <button className={buttonClass}>
                Accept on behalf of {ctx.organization.legalName}
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
