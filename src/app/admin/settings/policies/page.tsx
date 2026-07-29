import Link from "next/link";
import { requireTenantStaff } from "@/server/context";
import {
  listPolicyVersions,
  POLICY_LABELS,
  POLICY_TYPES,
} from "@/server/terms";
import { Card, ErrorNotice, buttonClass, inputClass } from "@/components/ui";
import type { PolicyType } from "@/generated/prisma/client";
import { publishPolicyAction } from "./actions";

// One versioned editor per policy type. All four policies share the Terms
// versioning model; acceptance evidence only applies to Terms & Conditions.
export default async function PoliciesSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; error?: string; published?: string }>;
}) {
  const ctx = await requireTenantStaff("settings:manage");
  const params = await searchParams;
  const type: PolicyType =
    params.type && params.type in POLICY_LABELS
      ? (params.type as PolicyType)
      : "TERMS";
  const versions = await listPolicyVersions(ctx.tenant.id, type);
  const active = versions.find((v) => v.isActive);

  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Policies</h1>
      <p className="text-sm text-slate-600">
        Each policy is versioned: publishing creates a new active version and
        keeps the full history. Customers accept Terms &amp; Conditions once —
        new versions do not force re-acceptance, and the acceptance evidence
        trail is retained per version.
      </p>

      <nav className="flex flex-wrap gap-2">
        {POLICY_TYPES.map((entry) => (
          <Link
            key={entry}
            href={`/admin/settings/policies?type=${entry}`}
            className={`rounded-full px-3 py-1 text-sm ${
              entry === type
                ? "bg-slate-900 text-white"
                : "border border-slate-300 text-slate-600 hover:bg-slate-100"
            }`}
          >
            {POLICY_LABELS[entry]}
          </Link>
        ))}
      </nav>

      <ErrorNotice message={params.error} />
      {params.published ? (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {POLICY_LABELS[type]} published.
        </div>
      ) : null}

      <Card title={`Publish new ${POLICY_LABELS[type]} version`}>
        <form action={publishPolicyAction} className="space-y-3">
          <input type="hidden" name="type" value={type} />
          <label className="block text-xs font-medium text-slate-600">
            Policy text
            <textarea
              name="content"
              rows={10}
              required
              defaultValue={active?.content ?? ""}
              className={`${inputClass} mt-1`}
            />
          </label>
          <button className={buttonClass}>
            Publish as version {(versions[0]?.version ?? 0) + 1}
          </button>
        </form>
      </Card>

      <Card title="Version history">
        <ul className="space-y-1 text-sm">
          {versions.map((version) => (
            <li key={version.id} className="flex justify-between">
              <span>
                Version {version.version}
                {version.isActive ? (
                  <span className="ml-2 text-xs text-emerald-600">active</span>
                ) : null}
              </span>
              <span className="text-slate-500">
                {type === "TERMS"
                  ? `${version._count.acceptances} acceptance${
                      version._count.acceptances === 1 ? "" : "s"
                    } · `
                  : ""}
                {version.createdAt.toISOString().slice(0, 10)}
              </span>
            </li>
          ))}
          {versions.length === 0 ? (
            <li className="text-slate-500">
              No {POLICY_LABELS[type]} published yet.
            </li>
          ) : null}
        </ul>
      </Card>
    </div>
  );
}
