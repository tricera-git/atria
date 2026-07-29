import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCustomer } from "@/server/customer-context";
import {
  activePolicyVersion,
  POLICY_LABELS,
  POLICY_TYPES,
} from "@/server/terms";
import { Card } from "@/components/ui";
import type { PolicyType } from "@/generated/prisma/client";

const SLUGS: Record<string, PolicyType> = {
  shipping: "SHIPPING",
  refund: "REFUND",
  privacy: "PRIVACY",
};

// Read-only policy pages (Shipping, Refund, Privacy). Terms & Conditions has
// its own page with the acceptance flow at /portal/terms.
export default async function PortalPolicyPage({
  params,
}: {
  params: Promise<{ type: string }>;
}) {
  const ctx = await requireCustomer();
  const { type: slug } = await params;
  const type = SLUGS[slug];
  if (!type) notFound();
  const version = await activePolicyVersion(ctx.tenant.id, type);

  return (
    <div className="space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">{POLICY_LABELS[type]}</h1>
      <Card>
        {version ? (
          <>
            <p className="mb-3 text-xs text-slate-500">
              Version {version.version} · published{" "}
              {version.createdAt.toISOString().slice(0, 10)}
            </p>
            <div className="text-sm whitespace-pre-wrap text-slate-700">
              {version.content}
            </div>
          </>
        ) : (
          <p className="text-sm text-slate-600">
            This policy has not been published yet.
          </p>
        )}
      </Card>
      <p className="text-xs text-slate-500">
        See also:{" "}
        <Link href="/portal/terms" className="underline">
          {POLICY_LABELS.TERMS}
        </Link>
        {POLICY_TYPES.filter((t) => t !== "TERMS" && t !== type).map((t) => (
          <span key={t}>
            {" · "}
            <Link
              href={`/portal/policies/${t.toLowerCase()}`}
              className="underline"
            >
              {POLICY_LABELS[t]}
            </Link>
          </span>
        ))}
      </p>
    </div>
  );
}
