import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getAuthContext } from "@/server/context";
import { getCustomerContext } from "@/server/customer-context";
import { logoutAction } from "@/app/login/actions";
import { switchOrganizationAction } from "./actions";
import { PortalNav } from "./portal-nav";

export default async function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const auth = await getAuthContext();
  if (!auth) redirect("/login");
  const ctx = await getCustomerContext();
  if (!ctx) redirect("/?error=no_access");

  const storefront = ctx.tenant.branding?.storefrontName ?? ctx.tenant.name;

  const [cart, tier] = await Promise.all([
    prisma.cart.findFirst({
      where: {
        tenantId: ctx.tenant.id,
        customerOrgId: ctx.organization.id,
        createdByUserId: ctx.user.id,
        status: "ACTIVE",
      },
      include: { items: true },
    }),
    ctx.organization.tierId
      ? prisma.tier.findUnique({ where: { id: ctx.organization.tierId } })
      : null,
  ]);
  const cartCount =
    cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;

  return (
    <div className="flex min-h-screen flex-1 flex-col">
      <header className="border-b border-brand-line bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6">
          <div className="flex items-center gap-6">
            <Link href="/portal" className="flex items-center gap-2.5 py-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-ink">
                <span className="text-[14px] font-bold text-white">
                  {storefront[0]}
                </span>
              </div>
              <span className="text-[15px] font-bold tracking-tight">
                {storefront}
              </span>
              <span className="rounded border border-brand-line px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-brand-muted">
                Private portal
              </span>
            </Link>
            <PortalNav cartCount={cartCount} />
          </div>
          <div className="flex items-center gap-3 py-3">
            {ctx.memberships.length > 1 ? (
              <form
                action={switchOrganizationAction}
                className="flex items-center gap-1.5"
              >
                <select
                  name="orgId"
                  defaultValue={ctx.organization.id}
                  className="rounded-md border border-brand-line px-2 py-1 text-[13px]"
                >
                  {ctx.memberships.map((membership) => (
                    <option
                      key={membership.customerOrgId}
                      value={membership.customerOrgId}
                    >
                      {membership.organization.legalName}
                    </option>
                  ))}
                </select>
                <button className="rounded-md border border-brand-line px-2 py-1 text-[13px] hover:bg-gray-50">
                  Switch
                </button>
              </form>
            ) : (
              <div className="text-right">
                <p className="text-[13px] font-semibold leading-tight">
                  {ctx.organization.legalName}
                </p>
                {tier ? (
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
                    {tier.name} pricing
                  </p>
                ) : null}
              </div>
            )}
            <form action={logoutAction}>
              <button className="text-[12px] text-brand-muted underline hover:text-brand-ink">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>
      {ctx.organization.status === "SUSPENDED" ? (
        <div className="border-b border-amber-200 bg-amber-50 px-6 py-2 text-center text-[13px] text-amber-800">
          Your account is currently suspended from ordering. Contact support
          with any questions.
        </div>
      ) : null}
      <main className="mx-auto w-full max-w-6xl flex-1 p-6">{children}</main>
      <footer className="border-t border-brand-line bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap gap-4 px-6 py-3 text-[11px] text-brand-muted">
          <Link href="/portal/terms" className="hover:underline">
            Terms &amp; Conditions
          </Link>
          <Link href="/portal/policies/shipping" className="hover:underline">
            Shipping Policy
          </Link>
          <Link href="/portal/policies/refund" className="hover:underline">
            Refund Policy
          </Link>
          <Link href="/portal/policies/privacy" className="hover:underline">
            Privacy Policy
          </Link>
        </div>
      </footer>
    </div>
  );
}
