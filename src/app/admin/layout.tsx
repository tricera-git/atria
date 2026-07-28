import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthContext, getStaffContext } from "@/server/context";
import { getActiveTenant } from "@/server/tenant-context";
import { logoutAction } from "@/app/login/actions";

const NAV = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/orders", label: "Orders" },
  { href: "/admin/applications", label: "Applications" },
  { href: "/admin/customers", label: "Customers" },
  { href: "/admin/catalog", label: "Catalog" },
  { href: "/admin/pricing", label: "Price Rules" },
  { href: "/admin/loyalty", label: "Loyalty" },
  { href: "/admin/sales", label: "Sales" },
  { href: "/admin/staff", label: "Staff" },
  { href: "/admin/roles", label: "Roles & Permissions" },
  { href: "/admin/settings", label: "Settings" },
  { href: "/admin/audit", label: "Audit Log" },
];

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const auth = await getAuthContext();
  if (!auth) redirect("/login");

  const tenant = await getActiveTenant();
  if (!tenant) {
    return (
      <CenteredNotice message="No tenant is configured for this domain. Use a tenant address like fyf-medical.localhost:3000." />
    );
  }
  const ctx = await getStaffContext();
  if (!ctx) {
    return (
      <CenteredNotice message="Your account does not have staff access to this tenant." />
    );
  }
  if (tenant.status !== "ACTIVE") {
    return (
      <CenteredNotice message="This tenant is currently suspended. Contact platform support." />
    );
  }

  return (
    <div className="flex min-h-screen flex-1">
      <aside className="flex w-60 flex-col border-r border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-4">
          <div className="text-sm font-semibold">
            {tenant.branding?.storefrontName ?? tenant.name}
          </div>
          <div className="text-xs text-slate-500">Tenant Admin</div>
        </div>
        <nav className="flex-1 space-y-1 p-2">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="block rounded-md px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-slate-200 p-4 text-xs text-slate-500">
          <div className="truncate font-medium text-slate-700">
            {ctx.user.name}
          </div>
          <div className="mb-2 truncate">{ctx.membership.role.name}</div>
          <form action={logoutAction}>
            <button className="underline hover:text-slate-700">Sign out</button>
          </form>
        </div>
      </aside>
      <main className="flex-1 p-8">{children}</main>
    </div>
  );
}

function CenteredNotice({ message }: { message: string }) {
  return (
    <main className="flex min-h-screen flex-1 items-center justify-center p-6">
      <div className="max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center shadow-sm">
        <p className="text-sm text-slate-700">{message}</p>
        <Link href="/login" className="mt-3 inline-block text-sm underline">
          Back to sign in
        </Link>
      </div>
    </main>
  );
}
