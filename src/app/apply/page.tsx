import Link from "next/link";
import { notFound } from "next/navigation";
import { getActiveTenant } from "@/server/tenant-context";
import { activeFieldDefinitions } from "@/server/applications";
import { ErrorNotice } from "@/components/ui";
import { ApplyForm } from "./apply-form";
import { submitApplicationAction } from "./actions";

// Public application page (codex §8, §9; design screens 6–7): stepper header,
// card-framed dynamic form, and a "what happens next" confirmation. Shows no
// product or pricing information.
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
  const submitted = Boolean(params.submitted);

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-brand-bg">
      <header className="border-b border-brand-line bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-ink">
              <span className="text-[15px] font-bold text-white">{name[0]}</span>
            </div>
            <span className="text-[16px] font-bold tracking-tight">{name}</span>
          </div>
          <p className="text-[13px] text-brand-muted">
            Already a partner?{" "}
            <Link href="/login" className="font-medium text-brand-blue hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-10">
        {/* Stepper */}
        <div className="mb-10 flex items-center justify-center gap-3">
          <Step number={1} label="Business Profile" state={submitted ? "done" : "active"} />
          <div className="h-px w-24 bg-brand-line sm:w-40" />
          <Step number={2} label="Confirmation" state={submitted ? "active" : "todo"} />
        </div>

        {submitted ? (
          <div className="text-center">
            <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-3xl bg-emerald-50">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-green text-[18px] font-bold text-white">
                ✓
              </span>
            </div>
            <h1 className="text-[28px] font-bold tracking-tight">
              Application received!
            </h1>
            <p className="mx-auto mt-3 max-w-md text-[14px] leading-relaxed text-brand-muted">
              Thank you for applying to join {name}. Our team will review your
              account details shortly.
            </p>

            <div className="mx-auto mt-8 max-w-md rounded-2xl border border-brand-line bg-white p-6 text-left">
              <p className="mb-4 text-[11px] font-semibold uppercase tracking-wider text-brand-faint">
                What happens next?
              </p>
              <div className="space-y-4">
                <NextStep
                  title="Verification review"
                  detail="Our team verifies your business details and credentials (if applicable)."
                />
                <NextStep
                  title="Approval email"
                  detail="You'll receive an email once your account is ready for use."
                />
                <NextStep
                  title="Start ordering"
                  detail="Sign in any time with an email sign-in link to check status or respond to questions."
                />
              </div>
            </div>
            <Link
              href="/login"
              className="mt-6 inline-block text-[13px] font-medium text-brand-muted hover:text-brand-ink"
            >
              ← Go to sign in
            </Link>
          </div>
        ) : (
          <>
            <div className="rounded-2xl border border-brand-line bg-white p-8">
              <h1 className="text-[26px] font-bold tracking-tight">
                Partner Application
              </h1>
              <p className="mt-2 mb-8 text-[14px] leading-relaxed text-brand-muted">
                Join the {name} wholesale network. Our team will review your
                application once submitted.
              </p>
              <ErrorNotice message={params.error} />
              <div className={params.error ? "mt-4" : ""}>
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
              </div>
            </div>
            <p className="mt-4 text-center text-[11px] text-brand-faint">
              By applying, you agree to {name}&apos;s Terms of Trade and Data
              Privacy Policy.
            </p>
          </>
        )}
      </main>

      <footer className="border-t border-brand-line bg-white py-4 text-center text-[11px] text-brand-faint">
        © {new Date().getFullYear()} {name}. All rights reserved.
      </footer>
    </div>
  );
}

function Step({
  number,
  label,
  state,
}: {
  number: number;
  label: string;
  state: "active" | "done" | "todo";
}) {
  return (
    <div className="flex items-center gap-2.5">
      <span
        className={`flex h-8 w-8 items-center justify-center rounded-full text-[13px] font-semibold ${
          state === "active"
            ? "bg-brand-blue text-white"
            : state === "done"
              ? "bg-brand-green text-white"
              : "bg-brand-line text-brand-muted"
        }`}
      >
        {state === "done" ? "✓" : number}
      </span>
      <span
        className={`text-[13px] font-medium ${
          state === "active"
            ? "text-brand-blue"
            : state === "done"
              ? "text-brand-ink"
              : "text-brand-faint"
        }`}
      >
        {label}
      </span>
    </div>
  );
}

function NextStep({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-blue-50 text-[12px] font-bold text-brand-blue">
        •
      </span>
      <div>
        <p className="text-[13px] font-semibold">{title}</p>
        <p className="mt-0.5 text-[12px] leading-relaxed text-brand-muted">
          {detail}
        </p>
      </div>
    </div>
  );
}
