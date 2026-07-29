import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireCustomer } from "@/server/customer-context";
import { orgHasAcceptedActiveTerms } from "@/server/terms";
import { storeCreditBalance } from "@/server/store-credit";
import { loyaltyBalance } from "@/server/loyalty";
import { listOpenQuotes } from "@/server/quotes";
import { CUSTOMER_ROLE_LABELS } from "@/lib/customer-permissions";
import { Card, StatCard, StatusBadge } from "@/components/ui";

export default async function PortalHome() {
  const ctx = await requireCustomer();
  const [locationCount, memberCount, termsAccepted, openApplication, tier] =
    await Promise.all([
      prisma.customerLocation.count({
        where: { customerOrgId: ctx.organization.id, isActive: true },
      }),
      prisma.customerMembership.count({
        where: { customerOrgId: ctx.organization.id, status: "ACTIVE" },
      }),
      orgHasAcceptedActiveTerms(ctx.tenant.id, ctx.organization.id),
      prisma.application.findFirst({
        where: {
          tenantId: ctx.tenant.id,
          applicantUserId: ctx.user.id,
          status: { in: ["SUBMITTED", "UNDER_REVIEW", "INFO_REQUESTED"] },
        },
      }),
      ctx.organization.tierId
        ? prisma.tier.findUnique({
            where: { id: ctx.organization.tierId },
          })
        : Promise.resolve(null),
    ]);
  const creditBalance = ctx.can("credit:view")
    ? await storeCreditBalance(ctx.tenant.id, ctx.organization.id)
    : null;
  const [points, openQuotes] = await Promise.all([
    ctx.can("loyalty:view")
      ? loyaltyBalance(ctx.tenant.id, ctx.organization.id)
      : Promise.resolve(null),
    listOpenQuotes(ctx.tenant.id, ctx.organization.id),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <h1 className="text-[22px] font-bold tracking-tight">{ctx.organization.legalName}</h1>
        <StatusBadge status={ctx.organization.status} />
        <span className="text-sm text-slate-500">
          You are {CUSTOMER_ROLE_LABELS[ctx.membership.role]}
        </span>
        {tier ? (
          <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-xs font-medium text-white">
            {tier.name} tier
          </span>
        ) : null}
      </div>

      {!ctx.organization.onboardingComplete ? (
        <Card>
          <p className="text-sm text-amber-700">
            Your account setup isn&apos;t finished — some required business
            details are missing. Please{" "}
            <Link href="/apply" className="underline">
              complete your application details
            </Link>
            .
          </p>
        </Card>
      ) : null}

      {openApplication ? (
        <Card>
          <p className="text-sm text-slate-700">
            Your application is{" "}
            <span className="font-medium">
              {openApplication.status.replace("_", " ").toLowerCase()}
            </span>
            .{" "}
            <Link href="/portal/application" className="underline">
              View application
            </Link>
          </p>
        </Card>
      ) : null}

      {openQuotes.map((quote) => (
        <Card key={quote.id}>
          <p className="text-sm text-slate-700">
            <span className="font-medium">{quote.createdBy.name}</span> at{" "}
            {ctx.tenant.branding?.storefrontName ?? ctx.tenant.name} prepared an
            order for you ({quote.items.length} item
            {quote.items.length === 1 ? "" : "s"}).{" "}
            <Link href={`/portal/quotes/${quote.id}`} className="underline">
              Review &amp; checkout
            </Link>
          </p>
        </Card>
      ))}

      {!termsAccepted ? (
        <Card>
          <p className="text-sm text-amber-700">
            Terms acceptance is required before your first order.{" "}
            <Link href="/portal/terms" className="underline">
              Review and accept the terms
            </Link>
            .
          </p>
        </Card>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {creditBalance && Number(creditBalance) > 0 ? (
          <StatCard
            label="Store credit"
            value={`$${Number(creditBalance).toFixed(2)}`}
          />
        ) : (
          <StatCard label="Locations" value={locationCount} />
        )}
        {points !== null && Number(points) > 0 ? (
          <StatCard
            label="Loyalty points"
            value={Number(points).toFixed(0)}
          />
        ) : (
          <StatCard label="Users" value={memberCount} />
        )}
        <StatCard
          label="Shop"
          value={
            <Link href="/portal/shop" className="underline">
              Browse
            </Link>
          }
        />
        <StatCard
          label="Orders"
          value={
            <Link href="/portal/orders" className="underline">
              View
            </Link>
          }
        />
      </div>
    </div>
  );
}
