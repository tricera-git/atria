import { notFound } from "next/navigation";
import { getActiveTenant } from "@/server/tenant-context";
import { getInvitationByToken } from "@/server/invitations";
import { CUSTOMER_ROLE_LABELS } from "@/lib/customer-permissions";
import { Card, ErrorNotice, buttonClass, inputClass } from "@/components/ui";
import { acceptInvitationAction } from "./actions";

export default async function InvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { token } = await params;
  const query = await searchParams;
  const tenant = await getActiveTenant();
  if (!tenant) notFound();
  const name = tenant.branding?.storefrontName ?? tenant.name;
  const invitation = await getInvitationByToken(tenant.id, token);

  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center">
          <h1 className="text-2xl font-semibold">{name}</h1>
          <p className="mt-1 text-sm text-slate-500">Accept your invitation</p>
        </div>

        {!invitation ? (
          <Card>
            <p className="text-sm text-slate-700">
              This invitation is invalid, already used, or expired. Ask your
              contact to send a new one.
            </p>
          </Card>
        ) : (
          <>
            <ErrorNotice message={query.error} />
            <Card>
              <p className="mb-4 text-sm text-slate-600">
                Invitation for{" "}
                <span className="font-medium">{invitation.email}</span> to join{" "}
                <span className="font-medium">
                  {invitation.organization?.legalName ?? invitation.newOrgName}
                </span>{" "}
                as {CUSTOMER_ROLE_LABELS[invitation.role]}.
              </p>
              <form action={acceptInvitationAction} className="space-y-3">
                <input type="hidden" name="token" value={token} />
                <label className="block text-sm font-medium">
                  Your name
                  <input name="name" required className={`${inputClass} mt-1`} />
                </label>
                <label className="block text-sm font-medium">
                  Set a password (optional — email sign-in links always work)
                  <input
                    name="password"
                    type="password"
                    minLength={10}
                    className={`${inputClass} mt-1`}
                  />
                </label>
                <button className={`${buttonClass} w-full`}>
                  Accept invitation
                </button>
              </form>
            </Card>
          </>
        )}
      </div>
    </main>
  );
}
