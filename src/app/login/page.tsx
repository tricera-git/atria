import { redirect } from "next/navigation";
import { getAuthContext } from "@/server/context";
import { getActiveTenant } from "@/server/tenant-context";
import { buttonClass, inputClass, ErrorNotice } from "@/components/ui";
import { destinationForUser, magicLinkAction, passwordLoginAction } from "./actions";

// Seeded development accounts (prisma/seed.ts). Rendered only outside
// production, and only for the context the current host serves.
const DEV_PASSWORD = "Welcome1234!!";
const DEV_ACCOUNTS = {
  platform: [
    { label: "Platform Super Admin", email: "cfisk@tricera.io" },
  ],
  tenant: [
    { label: "Super Admin", email: "admin@fyfmedical.com" },
    { label: "Operations", email: "ops@fyfmedical.com" },
    { label: "Sales", email: "sarah@fyfmedical.com" },
    { label: "Accounting", email: "accounting@fyfmedical.com" },
    { label: "Customer — Owner", email: "dan@pureaesthetics.example" },
    { label: "Customer — Purchaser", email: "kerry@pureaesthetics.example" },
  ],
};

function DevCredentials({ context }: { context: "platform" | "tenant" }) {
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-amber-700">
        Dev accounts — one-click sign in
      </p>
      <div className="space-y-1.5">
        {DEV_ACCOUNTS[context].map((account) => (
          <a
            key={account.email}
            href={`/dev/login?email=${encodeURIComponent(account.email)}`}
            className="flex w-full items-baseline justify-between gap-2 rounded-md border border-amber-200 bg-white px-3 py-1.5 text-left text-sm hover:bg-amber-100"
          >
            <span className="font-medium text-slate-800">{account.label}</span>
            <span className="truncate text-xs text-slate-500">
              {account.email}
            </span>
          </a>
        ))}
      </div>
      <p className="mt-2 text-xs text-amber-700/70">
        Password for all dev accounts: <code>{DEV_PASSWORD}</code>
      </p>
    </div>
  );
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; sent?: string }>;
}) {
  const params = await searchParams;
  const auth = await getAuthContext();
  if (auth) redirect(await destinationForUser(auth.user.id));

  const tenant = await getActiveTenant();
  const title =
    tenant?.branding?.storefrontName ?? tenant?.name ?? "Gatehouse";
  const showDevAccounts = process.env.NODE_ENV !== "production";

  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <div className="w-full max-w-sm space-y-5">
        <div className="text-center">
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="mt-1 text-sm text-slate-500">Sign in to continue</p>
        </div>

        <ErrorNotice
          message={
            params.error === "invalid"
              ? "Invalid email or password."
              : params.error === "forbidden"
                ? "Your account does not have access to that area."
                : null
          }
        />
        {params.sent ? (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            If that email is registered, a sign-in link is on its way.
          </div>
        ) : null}

        <form
          action={passwordLoginAction}
          className="space-y-3 rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
        >
          <label className="block text-sm font-medium">
            Email
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="block text-sm font-medium">
            Password
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
              className={`${inputClass} mt-1`}
            />
          </label>
          <button type="submit" className={`${buttonClass} w-full`}>
            Sign in
          </button>
        </form>

        <form
          action={magicLinkAction}
          className="space-y-3 rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
        >
          <p className="text-sm text-slate-600">
            Or get a one-time sign-in link by email:
          </p>
          <input
            name="email"
            type="email"
            required
            placeholder="you@example.com"
            className={inputClass}
          />
          <button
            type="submit"
            className={`${buttonClass} w-full bg-slate-600 hover:bg-slate-500`}
          >
            Email me a sign-in link
          </button>
        </form>

        {showDevAccounts ? (
          <DevCredentials context={tenant ? "tenant" : "platform"} />
        ) : null}
      </div>
    </main>
  );
}
