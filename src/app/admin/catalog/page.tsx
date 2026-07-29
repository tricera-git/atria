import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import {
  Card,
  ErrorNotice,
  StatusBadge,
  buttonClass,
  inputClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import { createBundleAction, createFamilyAction } from "./actions";

export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaff();
  const params = await searchParams;
  const canManage = ctx.can("catalog:manage");

  const [families, bundles, componentSkus] = await Promise.all([
    prisma.productFamily.findMany({
      where: { tenantId: ctx.tenant.id },
      include: {
        _count: { select: { skus: true } },
        tagAssignments: { include: { tag: true } },
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
    prisma.productSKU.findMany({
      where: { tenantId: ctx.tenant.id, isBundle: true },
      include: { components: { include: { component: true } } },
      orderBy: { name: "asc" },
    }),
    prisma.productSKU.findMany({
      where: { tenantId: ctx.tenant.id, isBundle: false },
      orderBy: { name: "asc" },
    }),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-[22px] font-bold tracking-tight">Products</h1>
        <Link
          href="/admin/catalog/import"
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100"
        >
          Import CSV
        </Link>
      </div>
      <ErrorNotice message={params.error} />

      <Card title="Product families">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Family</th>
              <th className={thClass}>Tags</th>
              <th className={thClass}>SKUs</th>
              <th className={thClass}>Status</th>
            </tr>
          </thead>
          <tbody>
            {families.map((family) => (
              <tr key={family.id}>
                <td className={tdClass}>
                  <Link
                    href={`/admin/catalog/${family.id}`}
                    className="font-medium underline"
                  >
                    {family.name}
                  </Link>
                  <span className="ml-2 text-xs text-slate-400">
                    /{family.slug}
                  </span>
                </td>
                <td className={`${tdClass} text-xs text-slate-500`}>
                  {family.tagAssignments
                    .map((assignment) => assignment.tag.name)
                    .join(", ") || "—"}
                </td>
                <td className={tdClass}>{family._count.skus}</td>
                <td className={tdClass}>
                  <StatusBadge status={family.status.replace("_", " ")} />
                </td>
              </tr>
            ))}
            {families.length === 0 ? (
              <tr>
                <td colSpan={4} className={`${tdClass} text-slate-500`}>
                  No product families yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        {canManage ? (
          <form
            action={createFamilyAction}
            className="mt-4 flex max-w-2xl flex-wrap gap-3"
          >
            <label className="flex-1 text-xs font-medium text-slate-600">
              Family name
              <input
                name="name"
                required
                placeholder="e.g. BPC-157"
                className={`${inputClass} mt-1`}
              />
            </label>
            <label className="flex-1 text-xs font-medium text-slate-600">
              Description (optional)
              <input
                name="description"
                className={`${inputClass} mt-1`}
              />
            </label>
            <button className={`${buttonClass} self-end`}>Create family</button>
          </form>
        ) : null}
      </Card>

      <Card title="Bundles & kits">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Bundle</th>
              <th className={thClass}>SKU</th>
              <th className={thClass}>Components</th>
              <th className={thClass}>Price</th>
              <th className={thClass}>Status</th>
            </tr>
          </thead>
          <tbody>
            {bundles.map((bundle) => (
              <tr key={bundle.id}>
                <td className={tdClass}>
                  <Link
                    href={`/admin/catalog/sku/${bundle.id}`}
                    className="font-medium underline"
                  >
                    {bundle.name}
                  </Link>
                </td>
                <td className={tdClass}>
                  <code className="text-xs">{bundle.skuCode}</code>
                </td>
                <td className={`${tdClass} text-xs text-slate-500`}>
                  {bundle.components
                    .map(
                      (component) =>
                        `${component.quantity} × ${component.component.name}`,
                    )
                    .join(" · ")}
                </td>
                <td className={tdClass}>
                  ${Number(bundle.basePrice).toFixed(2)}
                </td>
                <td className={tdClass}>
                  <StatusBadge status={bundle.status.replace("_", " ")} />
                </td>
              </tr>
            ))}
            {bundles.length === 0 ? (
              <tr>
                <td colSpan={5} className={`${tdClass} text-slate-500`}>
                  No bundles yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>

        {canManage && componentSkus.length ? (
          <form action={createBundleAction} className="mt-4 max-w-2xl space-y-3">
            <div className="flex flex-wrap gap-3">
              <label className="flex-1 text-xs font-medium text-slate-600">
                Bundle name
                <input
                  name="name"
                  required
                  placeholder="e.g. Recovery Stack"
                  className={`${inputClass} mt-1`}
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Bundle SKU code
                <input
                  name="skuCode"
                  required
                  placeholder="e.g. RECOVERY-STACK"
                  className={`${inputClass} mt-1`}
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Price $
                <input
                  name="basePrice"
                  required
                  type="number"
                  step="0.01"
                  min="0"
                  className={`${inputClass} mt-1`}
                />
              </label>
            </div>
            {[0, 1, 2].map((index) => (
              <div key={index} className="flex gap-3">
                <label className="flex-1 text-xs font-medium text-slate-600">
                  {index === 0 ? "Component" : "Optional component"}
                  <select
                    name="componentSkuId"
                    defaultValue=""
                    className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-2 text-sm"
                  >
                    <option value="">Select SKU…</option>
                    {componentSkus.map((sku) => (
                      <option key={sku.id} value={sku.id}>
                        {sku.name} ({sku.skuCode})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium text-slate-600">
                  Qty
                  <input
                    name="componentQty"
                    type="number"
                    min="1"
                    defaultValue="1"
                    className={`${inputClass} mt-1 w-24`}
                  />
                </label>
              </div>
            ))}
            <button className={buttonClass}>Create bundle</button>
          </form>
        ) : null}
      </Card>
    </div>
  );
}
