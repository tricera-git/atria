import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { CUSTOMER_ROLE_LABELS } from "@/lib/customer-permissions";
import { orgHasAcceptedActiveTerms } from "@/server/terms";
import {
  Card,
  ErrorNotice,
  StatusBadge,
  buttonClass,
  inputClass,
  secondaryButtonClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import {
  inviteUserToOrgAction,
  setCustomerStatusAction,
} from "../actions";
import { assignTierAction } from "../../pricing/actions";
import { grantCreditAction } from "../../orders/actions";
import { storeCreditBalance } from "@/server/store-credit";

export default async function CustomerDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; approved?: string }>;
}) {
  const ctx = await requireTenantStaff();
  const { id } = await params;
  const query = await searchParams;
  const canManage = ctx.can("customers:manage");

  const org = await prisma.customerOrganization.findFirst({
    where: { id, tenantId: ctx.tenant.id },
    include: {
      tier: true,
      locations: { orderBy: { createdAt: "asc" } },
      memberships: {
        include: { user: true },
        orderBy: { createdAt: "asc" },
      },
      invitations: {
        where: { acceptedAt: null, expiresAt: { gt: new Date() } },
      },
    },
  });
  if (!org) notFound();
  const [termsAccepted, tiers, creditBalance, creditLedger] =
    await Promise.all([
      orgHasAcceptedActiveTerms(ctx.tenant.id, org.id),
      prisma.tier.findMany({
        where: { tenantId: ctx.tenant.id },
        orderBy: { rank: "asc" },
      }),
      storeCreditBalance(ctx.tenant.id, org.id),
      prisma.storeCreditLedger.findMany({
        where: { tenantId: ctx.tenant.id, customerOrgId: org.id },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
    ]);
  const canControlPricing = ctx.can("pricing:control");
  const canManageCredit = ctx.can("store_credit:manage");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">{org.legalName}</h1>
        <StatusBadge status={org.status} />
        {canManage ? (
          <div className="flex gap-2">
            {org.status !== "ACTIVE" ? (
              <form action={setCustomerStatusAction}>
                <input type="hidden" name="orgId" value={org.id} />
                <input type="hidden" name="status" value="ACTIVE" />
                <button className={secondaryButtonClass}>Activate</button>
              </form>
            ) : null}
            {org.status !== "SUSPENDED" ? (
              <form action={setCustomerStatusAction}>
                <input type="hidden" name="orgId" value={org.id} />
                <input type="hidden" name="status" value="SUSPENDED" />
                <button className={secondaryButtonClass}>Suspend</button>
              </form>
            ) : null}
          </div>
        ) : null}
      </div>
      <ErrorNotice message={query.error} />
      {query.approved ? (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          Application approved — customer created.
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Business details">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            {[
              ["Legal name", org.legalName],
              ["DBA", org.dba],
              ["EIN", org.ein],
              ["Business type", org.businessType],
              ["NPI", org.npi],
              ["License state", org.licenseState],
              ["Website", org.website],
              ["Est. volume", org.estimatedVolume],
              ["Approved", org.approvedAt?.toISOString().slice(0, 10)],
              ["Onboarding", org.onboardingComplete ? "complete" : "incomplete"],
              ["Terms", termsAccepted ? "accepted" : "not accepted"],
              [
                "Tier",
                org.tier
                  ? `${org.tier.name}${org.tierMode === "MANUAL_OVERRIDE" ? " (manual override)" : ""}`
                  : "None",
              ],
            ].map(([label, value]) => (
              <div key={label as string}>
                <dt className="text-xs uppercase tracking-wide text-slate-500">
                  {label}
                </dt>
                <dd className="text-slate-800">{value || "—"}</dd>
              </div>
            ))}
          </dl>
          {org.applicationId ? (
            <p className="mt-3 text-xs">
              <Link
                href={`/admin/applications/${org.applicationId}`}
                className="underline"
              >
                View original application
              </Link>
            </p>
          ) : null}
          {canControlPricing && tiers.length ? (
            <form
              action={assignTierAction}
              className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3"
            >
              <input type="hidden" name="customerOrgId" value={org.id} />
              <select
                name="tierId"
                defaultValue={org.tierId ?? ""}
                className="rounded-md border border-slate-300 px-2 py-1 text-sm"
              >
                <option value="">No tier</option>
                {tiers.map((tier) => (
                  <option key={tier.id} value={tier.id}>
                    {tier.name}
                  </option>
                ))}
              </select>
              <select
                name="tierMode"
                defaultValue={org.tierMode}
                className="rounded-md border border-slate-300 px-2 py-1 text-sm"
              >
                <option value="AUTOMATIC">Automatic</option>
                <option value="MANUAL_OVERRIDE">Manual override</option>
              </select>
              <button className={secondaryButtonClass}>Set tier</button>
            </form>
          ) : null}
        </Card>

        <Card title="Locations">
          <ul className="space-y-2 text-sm">
            {org.locations.map((location) => (
              <li key={location.id} className="flex justify-between">
                <span>
                  <span className="font-medium">{location.name}</span>{" "}
                  <span className="text-slate-500">
                    {[location.address1, location.city, location.state]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </span>
                <StatusBadge
                  status={location.isActive ? "ACTIVE" : "INACTIVE"}
                />
              </li>
            ))}
            {org.locations.length === 0 ? (
              <li className="text-slate-500">No locations.</li>
            ) : null}
          </ul>
        </Card>
      </div>

      <Card title={`Store credit — balance $${Number(creditBalance).toFixed(2)}`}>
        <ul className="space-y-1 text-xs text-slate-600">
          {creditLedger.map((entry) => (
            <li key={entry.id}>
              {entry.createdAt.toISOString().slice(0, 10)} ·{" "}
              <span
                className={
                  Number(entry.amount) >= 0
                    ? "text-emerald-700"
                    : "text-slate-800"
                }
              >
                {Number(entry.amount) >= 0 ? "+" : ""}$
                {Number(entry.amount).toFixed(2)}
              </span>{" "}
              · {entry.type.replace("_", " ").toLowerCase()}
              {entry.note ? ` — ${entry.note}` : ""} · balance $
              {Number(entry.balanceAfter).toFixed(2)}
            </li>
          ))}
          {creditLedger.length === 0 ? (
            <li className="text-slate-500">No store credit activity.</li>
          ) : null}
        </ul>
        {canManageCredit ? (
          <form
            action={grantCreditAction}
            className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3"
          >
            <input type="hidden" name="customerOrgId" value={org.id} />
            <input
              name="amount"
              type="number"
              step="0.01"
              min="0.01"
              required
              placeholder="Amount $"
              className={`${inputClass} w-28`}
            />
            <input
              name="note"
              required
              placeholder="Reason / note"
              className={`${inputClass} flex-1`}
            />
            <button className={secondaryButtonClass}>Grant credit</button>
          </form>
        ) : null}
      </Card>

      <Card title="Users">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Name</th>
              <th className={thClass}>Email</th>
              <th className={thClass}>Role</th>
              <th className={thClass}>Status</th>
            </tr>
          </thead>
          <tbody>
            {org.memberships.map((membership) => (
              <tr key={membership.id}>
                <td className={tdClass}>{membership.user.name}</td>
                <td className={tdClass}>{membership.user.email}</td>
                <td className={tdClass}>
                  {CUSTOMER_ROLE_LABELS[membership.role]}
                </td>
                <td className={tdClass}>
                  <StatusBadge status={membership.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {org.invitations.length > 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            Pending invitations: {org.invitations.map((i) => i.email).join(", ")}
          </p>
        ) : null}
        {canManage ? (
          <form
            action={inviteUserToOrgAction}
            className="mt-4 flex max-w-xl flex-wrap gap-3"
          >
            <input type="hidden" name="orgId" value={org.id} />
            <input
              name="email"
              type="email"
              required
              placeholder="user@company.com"
              className={`${inputClass} flex-1`}
            />
            <select
              name="role"
              defaultValue="PURCHASER"
              className="rounded-md border border-slate-300 px-2 py-2 text-sm"
            >
              {Object.entries(CUSTOMER_ROLE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <button className={buttonClass}>Invite user</button>
          </form>
        ) : null}
      </Card>
    </div>
  );
}
