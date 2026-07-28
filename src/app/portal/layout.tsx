import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthContext } from "@/server/context";
import { getCustomerContext } from "@/server/customer-context";
import { logoutAction } from "@/app/login/actions";
import { switchOrganizationAction } from "./actions";

const NAV = [
  { href: "/portal", label: "Home" },
  { href: "/portal/shop", label: "Shop" },
  { href: "/portal/cart", label: "Cart" },
  { href: "/portal/orders", label: "Orders" },
  { href: "/portal/organization", label: "Organization" },
  { href: "/portal/terms", label: "Terms" },
];

export default async function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const auth = await getAuthContext();
  if (!auth) redirect("/login");
  const ctx = await getCustomerContext();
  if (!ctx) redirect("/?error=no_access");

  const storefront =
    ctx.tenant.branding?.storefrontName ?? ctx.tenant.name;

  return (
    <div className="flex min-h-screen flex-1 flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 py-3">
          <div className="flex items-center gap-6">
            <span className="text-sm font-semibold">{storefront}</span>
            <nav className="flex gap-4">
              {NAV.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="text-sm text-slate-600 hover:text-slate-900"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-3">
            {ctx.memberships.length > 1 ? (
              <form
                action={switchOrganizationAction}
                className="flex items-center gap-1 text-sm"
              >
                <span className="text-slate-500">Ordering for:</span>
                <select
                  name="orgId"
                  defaultValue={ctx.organization.id}
                  className="rounded-md border border-slate-300 px-2 py-1 text-sm"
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
                <button className="rounded-md border border-slate-300 px-2 py-1 text-sm hover:bg-slate-50">
                  Switch
                </button>
              </form>
            ) : (
              <span className="text-sm text-slate-500">
                {ctx.organization.legalName}
              </span>
            )}
            <form action={logoutAction}>
              <button className="text-sm text-slate-500 underline hover:text-slate-700">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>
      {ctx.organization.status === "SUSPENDED" ? (
        <div className="border-b border-amber-200 bg-amber-50 px-6 py-2 text-center text-sm text-amber-800">
          Your account is currently suspended from ordering. Contact support
          with any questions.
        </div>
      ) : null}
      <main className="mx-auto w-full max-w-5xl flex-1 p-6">{children}</main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap gap-4 px-6 py-3 text-xs text-slate-500">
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
