import { redirect } from "next/navigation";
import { getAuthContext } from "@/server/context";
import { getActiveTenant } from "@/server/tenant-context";
import { buttonClass, inputClass, ErrorNotice } from "@/components/ui";
import { destinationForUser, magicLinkAction, passwordLoginAction } from "./actions";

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
      </div>
    </main>
  );
}
