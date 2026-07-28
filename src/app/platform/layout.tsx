import Link from "next/link";
import { requirePlatformAdmin } from "@/server/context";
import { logoutAction } from "@/app/login/actions";

const NAV = [
  { href: "/platform", label: "Dashboard" },
  { href: "/platform/tenants", label: "Tenants" },
  { href: "/platform/audit", label: "Audit" },
];

export default async function PlatformLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user } = await requirePlatformAdmin();

  return (
    <div className="flex min-h-screen flex-1">
      <aside className="flex w-56 flex-col border-r border-slate-800 bg-slate-950 text-slate-200">
        <div className="border-b border-slate-800 px-4 py-4">
          <div className="text-sm font-semibold text-white">Gatehouse</div>
          <div className="text-xs text-slate-400">Platform Admin</div>
        </div>
        <nav className="flex-1 space-y-1 p-2">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="block rounded-md px-3 py-2 text-sm hover:bg-slate-800"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-slate-800 p-4 text-xs text-slate-400">
          <div className="mb-2 truncate">{user.email}</div>
          <form action={logoutAction}>
            <button className="text-slate-300 underline hover:text-white">
              Sign out
            </button>
          </form>
        </div>
      </aside>
      <main className="flex-1 p-8">{children}</main>
    </div>
  );
}
