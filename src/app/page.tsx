import Link from "next/link";
import { getActiveTenant } from "@/server/tenant-context";
import { buttonClass, ErrorNotice } from "@/components/ui";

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

  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <div className="w-full max-w-md space-y-6 text-center">
        <h1 className="text-3xl font-semibold">{name}</h1>
        <p className="text-slate-600">
          {tenant
            ? "A private wholesale storefront for approved customers."
            : "Gated B2B commerce platform."}
        </p>
        <ErrorNotice
          message={
            params.error === "no_access"
              ? "Your account is signed in but has no access on this site."
              : null
          }
        />
        <div className="flex justify-center gap-3">
          <Link href="/login" className={buttonClass}>
            Sign in
          </Link>
        </div>
        {tenant ? (
          <p className="text-sm text-slate-500">
            New customer? Applications open in a later phase.
          </p>
        ) : null}
      </div>
    </main>
  );
}
