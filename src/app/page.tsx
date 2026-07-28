import Link from "next/link";
import { headers } from "next/headers";
import { getActiveTenant } from "@/server/tenant-context";
import { getAuthContext } from "@/server/context";
import { accessLinksForUser } from "@/server/tenant-links";
import { logoutAction } from "@/app/login/actions";
import { buttonClass, secondaryButtonClass } from "@/components/ui";

// Gated landing page (codex §8): unauthenticated visitors see branding and
// entry points only — never products, pricing, or inventory.
export default async function LandingPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const tenant = await getActiveTenant();
  const name = tenant?.branding?.storefrontName ?? tenant?.name ?? "Gatehouse";
  const auth = await getAuthContext();

  // A signed-in user with no access on this host gets routed to the places
  // their account can actually go, instead of a dead end.
  let access: Awaited<ReturnType<typeof accessLinksForUser>> | null = null;
  if (auth && params.error === "no_access") {
    const headerStore = await headers();
    access = await accessLinksForUser(
      auth.user.id,
      headerStore.get("host") ?? "localhost:3000",
    );
  }

  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <div className="w-full max-w-md space-y-6 text-center">
        <h1 className="text-3xl font-semibold">{name}</h1>
        <p className="text-slate-600">
          {tenant
            ? "A private wholesale storefront for approved customers."
            : "Gated B2B commerce platform."}
        </p>

        {auth && access ? (
          <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-5 text-left">
            <p className="text-sm text-slate-700">
              You are signed in as{" "}
              <span className="font-medium">{auth.user.email}</span>, but that
              account has no access on this site.
            </p>
            {access.tenants.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
                  Your account works here
                </p>
                {access.tenants.map((link) => (
                  <a
                    key={link.url}
                    href={link.url}
                    className="block rounded-md border border-amber-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-amber-100"
                  >
                    {link.tenantName}
                  </a>
                ))}
              </div>
            ) : null}
            {access.platform ? (
              <Link
                href="/platform"
                className="block rounded-md border border-amber-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-amber-100"
              >
                Platform Admin
              </Link>
            ) : null}
            <form action={logoutAction}>
              <button className={`${secondaryButtonClass} w-full`}>
                Sign out and use a different account
              </button>
            </form>
          </div>
        ) : (
          <div className="flex justify-center gap-3">
            <Link href="/login" className={buttonClass}>
              Sign in
            </Link>
          </div>
        )}

        {tenant ? (
          <p className="text-sm text-slate-500">
            New customer?{" "}
            <Link href="/apply" className="underline">
              Apply for an account
            </Link>
          </p>
        ) : null}
      </div>
    </main>
  );
}
