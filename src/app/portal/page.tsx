import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireCustomer } from "@/server/customer-context";
import { orgHasAcceptedActiveTerms } from "@/server/terms";
import { storeCreditBalance } from "@/server/store-credit";
import { loyaltyBalance } from "@/server/loyalty";
import { listOpenQuotes } from "@/server/quotes";
import { CUSTOMER_ROLE_LABELS } from "@/lib/customer-permissions";
import {
  Card,
  ErrorNotice,
  StatCard,
  StatusBadge,
  secondaryButtonClass,
} from "@/components/ui";
import { redeemRewardAction } from "./actions";

export default async function PortalHome({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; redeemed?: string }>;
}) {
  const ctx = await requireCustomer();
  const query = await searchParams;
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
  const [points, openQuotes, rewards] = await Promise.all([
    ctx.can("loyalty:view")
      ? loyaltyBalance(ctx.tenant.id, ctx.organization.id)
      : Promise.resolve(null),
    listOpenQuotes(ctx.tenant.id, ctx.organization.id),
    ctx.can("loyalty:view")
      ? prisma.loyaltyReward.findMany({
          where: { tenantId: ctx.tenant.id, isActive: true },
          orderBy: [{ sortOrder: "asc" }, { pointsCost: "asc" }],
        })
      : Promise.resolve([]),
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

      <ErrorNotice message={query.error} />
      {query.redeemed ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-700">
          Reward redeemed: <strong>{query.redeemed}</strong>.
        </div>
      ) : null}

      {rewards.length > 0 && points !== null ? (
        <Card title="Loyalty rewards">
          <p className="mb-4 text-[12px] text-brand-muted">
            You have{" "}
            <span className="tnum font-bold text-brand-blue">
              {Number(points).toFixed(0)} points
            </span>
            . Redeem them for rewards below — store credit applies to your next
            order automatically.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {rewards.map((reward) => {
              const affordable = Number(points) >= reward.pointsCost;
              return (
                <div
                  key={reward.id}
                  className="flex flex-col justify-between rounded-xl border border-brand-line p-4"
                >
                  <div>
                    <p className="text-[14px] font-semibold">{reward.name}</p>
                    <p className="mt-0.5 text-[11px] text-brand-faint">
                      {reward.description ??
                        (reward.kind === "STORE_CREDIT"
                          ? `$${Number(reward.creditValue).toFixed(2)} store credit`
                          : reward.kind.toLowerCase().replace("_", " "))}
                    </p>
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <span className="tnum text-[13px] font-bold text-brand-blue">
                      {reward.pointsCost.toLocaleString()} pts
                    </span>
                    <form action={redeemRewardAction}>
                      <input type="hidden" name="rewardId" value={reward.id} />
                      <button
                        disabled={!affordable}
                        className={`${secondaryButtonClass} disabled:opacity-40`}
                      >
                        Redeem
                      </button>
                    </form>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
