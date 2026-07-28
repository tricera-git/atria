import Link from "next/link";
import { notFound } from "next/navigation";
import { getActiveTenant } from "@/server/tenant-context";
import { activeFieldDefinitions } from "@/server/applications";
import { Card, ErrorNotice } from "@/components/ui";
import { ApplyForm } from "./apply-form";
import { submitApplicationAction } from "./actions";

// Public application page (codex §8, §9): reachable without authentication on
// a tenant host. Shows no product or pricing information.
export default async function ApplyPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; submitted?: string }>;
}) {
  const params = await searchParams;
  const tenant = await getActiveTenant();
  if (!tenant) notFound();
  const name = tenant.branding?.storefrontName ?? tenant.name;
  const fields = await activeFieldDefinitions(tenant.id);

  return (
    <main className="flex flex-1 justify-center p-6">
      <div className="w-full max-w-lg space-y-5 py-8">
        <div className="text-center">
          <h1 className="text-2xl font-semibold">{name}</h1>
          <p className="mt-1 text-sm text-slate-500">
            Apply for a wholesale account
          </p>
        </div>

        {params.submitted ? (
          <Card>
            <div className="space-y-3 text-center">
              <p className="text-lg font-medium text-emerald-700">
                Application received
              </p>
              <p className="text-sm text-slate-600">
                We&apos;ll review your application and email you. You can sign in
                any time with an email sign-in link to check status or answer
                questions.
              </p>
              <Link href="/login" className="text-sm underline">
                Go to sign in
              </Link>
            </div>
          </Card>
        ) : (
          <>
            <ErrorNotice message={params.error} />
            <Card>
              <ApplyForm
                fields={fields.map((field) => ({
                  key: field.key,
                  label: field.label,
                  type: field.type,
                  required: field.required,
                  options: field.options,
                  visibleIf: field.visibleIf,
                  helpText: field.helpText,
                  span: field.span,
                }))}
                action={submitApplicationAction}
              />
            </Card>
            <p className="text-center text-xs text-slate-500">
              Already have an account?{" "}
              <Link href="/login" className="underline">
                Sign in
              </Link>
            </p>
          </>
        )}
      </div>
    </main>
  );
}
