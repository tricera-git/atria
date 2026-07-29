import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { API_SCOPES } from "@/server/api-keys";
import { Card, tableClass, tdClass, thClass } from "@/components/ui";
import { KeyManager, RotateButton } from "./key-manager";
import { revokeApiKeyAction } from "./actions";

export default async function ApiKeysPage() {
  const ctx = await requireTenantStaff("api_keys:manage");
  const keys = await prisma.apiKey.findMany({
    where: { tenantId: ctx.tenant.id },
    orderBy: { createdAt: "desc" },
  });
  const creators = await prisma.user.findMany({
    where: { id: { in: keys.map((k) => k.createdById).filter(Boolean) as string[] } },
  });
  const creatorById = new Map(creators.map((user) => [user.id, user.name]));

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">API keys</h1>
        <p className="mt-1 text-sm text-slate-600">
          Tenant-scoped keys for the REST API (<code>/api/v1/…</code>). Send as{" "}
          <code>Authorization: Bearer gh_…</code>. Secrets are stored hashed and
          shown only once.
        </p>
      </div>

      <Card title="Create a key">
        <KeyManager scopes={API_SCOPES} />
      </Card>

      <Card title="Keys">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Name</th>
              <th className={thClass}>Key</th>
              <th className={thClass}>Scopes</th>
              <th className={thClass}>Created</th>
              <th className={thClass}>Last used</th>
              <th className={thClass}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((key) => (
              <tr key={key.id} className={key.revokedAt ? "opacity-50" : ""}>
                <td className={tdClass}>
                  {key.name}
                  {key.revokedAt ? (
                    <span className="ml-2 rounded-full bg-red-50 px-2 py-0.5 text-[10px] text-red-600">
                      revoked
                    </span>
                  ) : null}
                  <div className="text-xs text-slate-400">
                    by {creatorById.get(key.createdById ?? "") ?? "—"}
                  </div>
                </td>
                <td className={tdClass}>
                  <code className="text-xs">{key.prefix}…</code>
                </td>
                <td className={`${tdClass} text-xs text-slate-600`}>
                  {Array.isArray(key.scopes)
                    ? (key.scopes as string[]).join(", ")
                    : "—"}
                </td>
                <td className={`${tdClass} text-xs text-slate-500`}>
                  {key.createdAt.toISOString().slice(0, 10)}
                </td>
                <td className={`${tdClass} text-xs text-slate-500`}>
                  {key.lastUsedAt
                    ? key.lastUsedAt.toISOString().replace("T", " ").slice(0, 16)
                    : "never"}
                </td>
                <td className={tdClass}>
                  {!key.revokedAt ? (
                    <div className="flex gap-3">
                      <RotateButton keyId={key.id} />
                      <form action={revokeApiKeyAction}>
                        <input type="hidden" name="keyId" value={key.id} />
                        <button className="text-xs text-red-500 underline hover:text-red-700">
                          Revoke
                        </button>
                      </form>
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
            {keys.length === 0 ? (
              <tr>
                <td colSpan={6} className={`${tdClass} text-slate-500`}>
                  No API keys yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
