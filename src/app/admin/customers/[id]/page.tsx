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
  addCustomerTagAction,
  inviteUserToOrgAction,
  removeCustomerTagAction,
  reviewTaxCertificateAction,
  setCustomerStatusAction,
  setSalesRepAction,
} from "../actions";
import { assignTierAction } from "../../pricing/actions";
import { grantCreditAction } from "../../orders/actions";
import { storeCreditBalance } from "@/server/store-credit";
import { customerHealth } from "@/server/customer-health";
import { loyaltyBalance } from "@/server/loyalty";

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
  const [health, taxCertificates, staffMembers, salesAgg, pointsBalance] =
    await Promise.all([
      customerHealth(ctx.tenant.id, org.id),
      prisma.taxExemptionCertificate.findMany({
        where: { customerOrgId: org.id },
        orderBy: { createdAt: "desc" },
      }),
      prisma.tenantStaffMembership.findMany({
        where: { tenantId: ctx.tenant.id, status: "ACTIVE" },
        include: { user: true },
        orderBy: { createdAt: "asc" },
      }),
      prisma.order.aggregate({
        where: {
          tenantId: ctx.tenant.id,
          customerOrgId: org.id,
          status: { in: ["RECEIVED", "SHIPPED", "DELIVERED"] },
        },
        _sum: { total: true },
        _count: true,
      }),
      loyaltyBalance(ctx.tenant.id, org.id),
    ]);
  const lifetimeValue = Number(salesAgg._sum.total ?? 0);
  const avgOrder = salesAgg._count > 0 ? lifetimeValue / salesAgg._count : 0;

  // Customer timeline (Phase I): orders + emitted events + audit entries for
  // this organization, merged newest-first.
  const [timelineOrders, timelineEvents, timelineAudit] = await Promise.all([
    prisma.order.findMany({
      where: { tenantId: ctx.tenant.id, customerOrgId: org.id },
      orderBy: { placedAt: "desc" },
      take: 10,
    }),
    prisma.outboundEvent.findMany({
      where: {
        tenantId: ctx.tenant.id,
        data: { path: ["customerOrgId"], equals: org.id },
      },
      orderBy: { occurredAt: "desc" },
      take: 15,
    }),
    prisma.auditLog.findMany({
      where: {
        tenantId: ctx.tenant.id,
        entityType: "CustomerOrganization",
        entityId: org.id,
      },
      include: { actor: true },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
  ]);
  const timeline = [
    ...timelineOrders.map((order) => ({
      id: `order-${order.id}`,
      at: order.placedAt,
      title: `Order #${order.orderNumber} — $${Number(order.total).toFixed(2)}`,
      detail: order.status.toLowerCase().replace(/_/g, " "),
      tone: "bg-blue-50 text-brand-blue",
    })),
    ...timelineEvents
      .filter((event) => !event.type.startsWith("order."))
      .map((event) => ({
        id: `event-${event.id}`,
        at: event.occurredAt,
        title: event.type.replace(/[._]/g, " "),
        detail:
          typeof (event.data as Record<string, unknown>).toTier === "string"
            ? `→ ${(event.data as Record<string, unknown>).toTier}`
            : "",
        tone: "bg-amber-50 text-brand-amber",
      })),
    ...timelineAudit.map((entry) => ({
      id: `audit-${entry.id}`,
      at: entry.createdAt,
      title: entry.action.replace(/[._]/g, " "),
      detail: entry.actor?.name ? `by ${entry.actor.name}` : "system",
      tone: "bg-emerald-50 text-brand-green",
    })),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, 15);
  const tags = Array.isArray(org.tags) ? (org.tags as string[]) : [];
  const rep = org.assignedSalesRepId
    ? staffMembers.find((m) => m.userId === org.assignedSalesRepId)
    : null;
  const initials = org.legalName
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const canControlPricing = ctx.can("pricing:control");
  const canManageCredit = ctx.can("store_credit:manage");

  return (
    <div className="space-y-6">
      {/* Identity hero (design screen 2): avatar, name, status, rep + stat row */}
      <section className="flex flex-col gap-5 rounded-xl border border-brand-line bg-white p-6 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-brand-bg text-[16px] font-bold text-brand-muted">
            {initials}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[22px] font-bold tracking-tight">
                {org.legalName}
              </h1>
              <StatusBadge status={org.status} />
            </div>
            <p className="mt-0.5 text-[12px] text-brand-muted">
              {[
                org.businessType,
                rep ? `${rep.user.name} (Sales)` : null,
                org.dba ? `dba ${org.dba}` : null,
              ]
                .filter(Boolean)
                .join(" · ") || "—"}
            </p>
            {canManage ? (
              <div className="mt-2 flex gap-2">
                {org.status !== "ACTIVE" ? (
                  <form action={setCustomerStatusAction}>
                    <input type="hidden" name="orgId" value={org.id} />
                    <input type="hidden" name="status" value="ACTIVE" />
                    <button className="text-[12px] text-brand-muted underline hover:text-brand-ink">
                      Activate
                    </button>
                  </form>
                ) : null}
                {org.status !== "SUSPENDED" ? (
                  <form action={setCustomerStatusAction}>
                    <input type="hidden" name="orgId" value={org.id} />
                    <input type="hidden" name="status" value="SUSPENDED" />
                    <button className="text-[12px] text-brand-muted underline hover:text-brand-ink">
                      Suspend
                    </button>
                  </form>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-faint">
              Lifetime value
            </p>
            <p className="tnum mt-1 text-[18px] font-bold">
              ${lifetimeValue.toLocaleString("en-US", { minimumFractionDigits: 2 })}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-faint">
              Avg order
            </p>
            <p className="tnum mt-1 text-[18px] font-bold">
              ${avgOrder.toLocaleString("en-US", { minimumFractionDigits: 2 })}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-faint">
              Loyalty bal
            </p>
            <p className="tnum mt-1 text-[18px] font-bold text-brand-blue">
              {Number(pointsBalance).toFixed(0)} pts
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-faint">
              Tier
            </p>
            <p className="mt-1 text-[18px] font-bold text-brand-green">
              {org.tier?.name ?? "—"}
            </p>
          </div>
        </div>
      </section>

      {/* Tags feed automation conditions ("Customer Tag = VIP") */}
      <section className="rounded-xl border border-brand-line bg-white p-5">
        <h2 className="mb-3 text-[14px] font-semibold">
          Customer attributes &amp; tags
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {tags.map((tag) => (
            <form key={tag} action={removeCustomerTagAction}>
              <input type="hidden" name="orgId" value={org.id} />
              <input type="hidden" name="tag" value={tag} />
              <button
                className="group inline-flex items-center gap-1.5 rounded-md border border-brand-line bg-brand-bg/60 px-2.5 py-1 text-[12px] font-medium hover:border-brand-faint"
                title="Remove tag"
              >
                {tag}
                <span className="text-brand-faint group-hover:text-brand-red">✕</span>
              </button>
            </form>
          ))}
          {canManage ? (
            <form action={addCustomerTagAction} className="flex items-center gap-1.5">
              <input type="hidden" name="orgId" value={org.id} />
              <input
                name="tag"
                required
                placeholder="+ Add tag"
                className="w-28 rounded-md border border-dashed border-brand-line bg-transparent px-2.5 py-1 text-[12px] placeholder:text-brand-blue focus:border-brand-blue focus:outline-none"
              />
            </form>
          ) : null}
          {tags.length === 0 && !canManage ? (
            <span className="text-[12px] text-brand-faint">No tags.</span>
          ) : null}
        </div>
      </section>
      {/* Activity timeline (Phase I) */}
      <section className="rounded-xl border border-brand-line bg-white p-5">
        <h2 className="mb-4 text-[14px] font-semibold">Activity timeline</h2>
        <div className="space-y-4">
          {timeline.map((entry, index) => (
            <div key={entry.id} className="flex gap-3">
              <div className="flex flex-col items-center">
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold ${entry.tone}`}
                >
                  •
                </span>
                {index < timeline.length - 1 ? (
                  <span className="my-0.5 h-full w-px bg-brand-line" />
                ) : null}
              </div>
              <div className="pb-1">
                <p className="text-[13px] font-medium capitalize leading-snug">
                  {entry.title}
                </p>
                <p className="mt-0.5 text-[11px] text-brand-faint">
                  {entry.at.toLocaleString("en-US", {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                  {entry.detail ? ` · ${entry.detail}` : ""}
                </p>
              </div>
            </div>
          ))}
          {timeline.length === 0 ? (
            <p className="text-[13px] text-brand-muted">No activity yet.</p>
          ) : null}
        </div>
      </section>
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

      <Card title="Customer health">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-4">
          {[
            ["Lifetime sales", `$${health.lifetimeSales}`],
            ["Order count", String(health.orderCount)],
            ["Avg order value", `$${health.averageOrderValue}`],
            [
              "Last order",
              health.lastOrderAt?.toISOString().slice(0, 10) ?? "never",
            ],
            ["Trailing 30d", `$${health.trailing30}`],
            ["Trailing 90d", `$${health.trailing90}`],
            ["Trailing 365d", `$${health.trailing365}`],
            ["Loyalty points", health.loyaltyBalance],
            ["Open cancellations", String(health.openCancellations)],
            ["Items in carts", String(health.activeCartValueItems)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs uppercase tracking-wide text-slate-500">
                {label}
              </dt>
              <dd className="text-slate-800">{value}</dd>
            </div>
          ))}
        </dl>
        {canManage ? (
          <form
            action={setSalesRepAction}
            className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3"
          >
            <input type="hidden" name="customerOrgId" value={org.id} />
            <label className="text-sm">
              Sales rep:{" "}
              <select
                name="salesRepId"
                defaultValue={org.assignedSalesRepId ?? ""}
                className="rounded-md border border-slate-300 px-2 py-1 text-sm"
              >
                <option value="">Unassigned</option>
                {staffMembers.map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {member.user.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Rep orders:{" "}
              <select
                name="repOrderApproval"
                defaultValue={org.repOrderApproval}
                className="rounded-md border border-slate-300 px-2 py-1 text-sm"
              >
                <option value="AUTOMATIC">Automatic</option>
                <option value="MANUAL">Manual customer approval</option>
              </select>
            </label>
            <button className={secondaryButtonClass}>Save</button>
          </form>
        ) : null}
      </Card>

      <Card title="Tax exemption">
        <ul className="space-y-2 text-sm">
          {taxCertificates.map((certificate) => (
            <li key={certificate.id} className="flex flex-wrap items-center gap-3">
              <StatusBadge status={certificate.status} />
              <a
                href={certificate.documentUrl}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                {certificate.jurisdiction}
                {certificate.certificateNumber
                  ? ` #${certificate.certificateNumber}`
                  : ""}
              </a>
              <span className="text-xs text-slate-500">
                {certificate.expirationDate
                  ? `expires ${certificate.expirationDate.toISOString().slice(0, 10)}`
                  : "no expiration"}
              </span>
              {certificate.status === "PENDING" && canManage ? (
                <span className="flex gap-2">
                  <form action={reviewTaxCertificateAction}>
                    <input
                      type="hidden"
                      name="customerOrgId"
                      value={org.id}
                    />
                    <input
                      type="hidden"
                      name="certificateId"
                      value={certificate.id}
                    />
                    <input type="hidden" name="approve" value="true" />
                    <button className={secondaryButtonClass}>Approve</button>
                  </form>
                  <form action={reviewTaxCertificateAction} className="flex gap-1">
                    <input
                      type="hidden"
                      name="customerOrgId"
                      value={org.id}
                    />
                    <input
                      type="hidden"
                      name="certificateId"
                      value={certificate.id}
                    />
                    <input type="hidden" name="approve" value="false" />
                    <input
                      name="note"
                      placeholder="Reject note"
                      className={`${inputClass} w-36`}
                    />
                    <button className={secondaryButtonClass}>Reject</button>
                  </form>
                </span>
              ) : null}
            </li>
          ))}
          {taxCertificates.length === 0 ? (
            <li className="text-slate-500">No certificates submitted.</li>
          ) : null}
        </ul>
      </Card>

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
