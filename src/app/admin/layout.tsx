import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthContext, getStaffContext } from "@/server/context";
import { getActiveTenant } from "@/server/tenant-context";
import { logoutAction } from "@/app/login/actions";
import { AdminNav } from "./admin-nav";
import { AdminTopbar } from "./admin-topbar";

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

  const initials = ctx.user.name
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="flex min-h-screen flex-1">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-brand-line bg-white lg:flex">
        <div className="flex h-16 items-center px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-brand-ink">
              <span className="text-[13px] font-bold text-white">
                {(tenant.branding?.storefrontName ?? tenant.name)[0]}
              </span>
            </div>
            <span className="truncate text-[15px] font-semibold tracking-tight">
              {tenant.branding?.storefrontName ?? tenant.name}
            </span>
          </div>
        </div>
        <AdminNav permissions={Array.from(ctx.permissions)} />
        <div className="border-t border-brand-line p-3">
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
              <button
                className="text-[11px] text-brand-muted underline hover:text-brand-ink"
                title="Sign out"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
      </aside>
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <AdminTopbar />
        <main className="mx-auto w-full max-w-[1400px] flex-1 p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}

function CenteredNotice({ message }: { message: string }) {
  return (
    <main className="flex min-h-screen flex-1 items-center justify-center p-6">
      <div className="max-w-md rounded-xl border border-brand-line bg-white p-6 text-center">
        <p className="text-[13px] text-brand-ink">{message}</p>
        <Link href="/login" className="mt-3 inline-block text-[13px] underline">
          Back to sign in
        </Link>
      </div>
    </main>
  );
}
