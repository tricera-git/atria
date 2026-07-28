import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { Card, ErrorNotice, buttonClass, inputClass } from "@/components/ui";
import { publishTermsAction } from "./actions";

export default async function TermsSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaff("settings:manage");
  const params = await searchParams;
  const versions = await prisma.termsVersion.findMany({
    where: { tenantId: ctx.tenant.id },
    include: { _count: { select: { acceptances: true } } },
    orderBy: { version: "desc" },
  });
  const active = versions.find((v) => v.isActive);

  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-xl font-semibold">Terms &amp; Conditions</h1>
      <ErrorNotice message={params.error} />
      <p className="text-sm text-slate-600">
        Publishing a new version does not require customers to re-accept
        (codex §11) — the acceptance evidence trail is retained per version.
      </p>

      <Card title="Publish new version">
        <form action={publishTermsAction} className="space-y-3">
          <textarea
            name="content"
            rows={10}
            required
            defaultValue={active?.content ?? ""}
            placeholder="Terms text…"
            className={inputClass}
          />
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
                {version._count.acceptances} acceptance
                {version._count.acceptances === 1 ? "" : "s"} ·{" "}
                {version.createdAt.toISOString().slice(0, 10)}
              </span>
            </li>
          ))}
          {versions.length === 0 ? (
            <li className="text-slate-500">No terms published yet.</li>
          ) : null}
        </ul>
      </Card>
    </div>
  );
}
