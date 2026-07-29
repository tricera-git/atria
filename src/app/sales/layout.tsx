import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthContext, getStaffContext } from "@/server/context";
import { getActiveTenant } from "@/server/tenant-context";
import { logoutAction } from "@/app/login/actions";
import { SalesNav } from "./sales-nav";
import { SalesTopbar } from "./sales-topbar";

// Rep-facing Sales portal shell (design screens 5 & 8). Requires staff access
// with sales permissions; managers can still use the full admin.
export default async function SalesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const auth = await getAuthContext();
  if (!auth) redirect("/login");
  const tenant = await getActiveTenant();
  if (!tenant || tenant.status !== "ACTIVE") redirect("/login");
  const ctx = await getStaffContext();
  if (!ctx) redirect("/?error=no_access");
  if (!ctx.can("sales_orders:manage")) redirect("/admin");

  const initials = ctx.user.name
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="flex min-h-screen flex-1">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-brand-line bg-white lg:flex">
        <div className="flex h-16 items-center gap-2 px-6">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-brand-ink">
            <span className="text-[13px] font-bold text-white">
              {(tenant.branding?.storefrontName ?? tenant.name)[0]}
            </span>
          </div>
          <span className="truncate text-[15px] font-semibold tracking-tight">
            {tenant.branding?.storefrontName ?? tenant.name}
          </span>
          <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-brand-blue">
            Sales
          </span>
        </div>
        <SalesNav />
        <div className="border-t border-brand-line p-3">
          <Link
            href="/admin"
            className="block px-3 pb-2 text-[11px] text-brand-muted underline hover:text-brand-ink"
          >
            Open full admin
          </Link>
          <div className="flex items-center gap-3 rounded-md px-3 py-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-bg text-[11px] font-semibold text-brand-muted">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium">{ctx.user.name}</p>
              <p className="truncate text-[11px] text-brand-faint">
                {ctx.membership.role.name}
              </p>
            </div>
            <form action={logoutAction}>
              <button className="text-[11px] text-brand-muted underline hover:text-brand-ink">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </aside>
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <SalesTopbar />
        <main className="mx-auto w-full max-w-[1200px] flex-1 p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
