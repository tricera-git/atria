import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import {
  Card,
  ErrorNotice,
  StatusBadge,
  buttonClass,
  inputClass,
  secondaryButtonClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import {
  addDocumentAction,
  addRestrictionAction,
  removeRestrictionAction,
  updateSkuAction,
  upsertLotAction,
} from "../../actions";

const STATUS_OPTIONS = [
  "ACTIVE",
  "HIDDEN",
  "COMING_SOON",
  "BACKORDERED",
  "DISCONTINUED",
  "RESTRICTED",
  "OUT_OF_STOCK",
];

export default async function SkuEditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ skuId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaff("catalog:manage");
  const { skuId } = await params;
  const query = await searchParams;

  const sku = await prisma.productSKU.findFirst({
    where: { id: skuId, tenantId: ctx.tenant.id },
    include: {
      family: true,
      components: { include: { component: true } },
      lots: {
        orderBy: { createdAt: "desc" },
        include: { documents: true },
      },
      documents: { where: { lotId: null } },
      restrictions: { include: { organization: true } },
    },
  });
  if (!sku) notFound();

  const organizations = await prisma.customerOrganization.findMany({
    where: { tenantId: ctx.tenant.id },
    orderBy: { legalName: "asc" },
  });
  const returnTo = `/admin/catalog/sku/${sku.id}`;

  return (
    <div className="space-y-6">
      <div>
        <Link
          href={sku.familyId ? `/admin/catalog/${sku.familyId}` : "/admin/catalog"}
          className="text-sm text-slate-500 underline"
        >
          ← {sku.family?.name ?? "Catalog"}
        </Link>
        <div className="mt-1 flex items-center gap-3">
          <h1 className="text-xl font-semibold">{sku.name}</h1>
          <code className="text-xs text-slate-500">{sku.skuCode}</code>
          <StatusBadge status={sku.status.replace("_", " ")} />
          {sku.isBundle ? (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">
              bundle
            </span>
          ) : null}
        </div>
        {sku.isBundle && sku.components.length ? (
          <p className="mt-1 text-sm text-slate-500">
            Contains:{" "}
            {sku.components
              .map(
                (component) =>
                  `${component.quantity} × ${component.component.name}`,
              )
              .join(" · ")}
          </p>
        ) : null}
      </div>
      <ErrorNotice message={query.error} />

      <Card title="Details & pricing">
        <form
          action={updateSkuAction}
          className="grid max-w-3xl grid-cols-2 gap-3 md:grid-cols-4"
        >
          <input type="hidden" name="skuId" value={sku.id} />
          <input
            name="name"
            defaultValue={sku.name}
            className={`${inputClass} col-span-2`}
          />
          <input
            name="variantLabel"
            defaultValue={sku.variantLabel ?? ""}
            placeholder="Variant label"
            className={inputClass}
          />
          <select
            name="status"
            defaultValue={sku.status}
            className="rounded-md border border-slate-300 px-2 py-2 text-sm"
          >
            {STATUS_OPTIONS.map((status) => (
              <option key={status} value={status}>
                {status.replace("_", " ")}
              </option>
            ))}
          </select>
          <input
            name="strength"
            defaultValue={sku.strength ?? ""}
            placeholder="Strength"
            className={inputClass}
          />
          <input
            name="vialSize"
            defaultValue={sku.vialSize ?? ""}
            placeholder="Vial size"
            className={inputClass}
          />
          <label className="text-xs text-slate-500">
            Base price
            <input
              name="basePrice"
              type="number"
              step="0.01"
              min="0"
              defaultValue={Number(sku.basePrice).toFixed(2)}
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs text-slate-500">
            Min qty
            <input
              name="minQuantity"
              type="number"
              min="1"
              defaultValue={sku.minQuantity}
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs text-slate-500">
            Qty on hand
            <input
              name="quantityOnHand"
              type="number"
              min="0"
              defaultValue={sku.quantityOnHand}
              className={`${inputClass} mt-1`}
            />
          </label>
          <button className={`${buttonClass} col-span-2 self-end`}>Save</button>
        </form>
        <p className="mt-2 text-xs text-slate-500">
          Price changes are audited and take effect immediately, including for
          items already in carts (checkout always reprices).
        </p>
      </Card>

      {!sku.isBundle ? (
        <Card title="Lots / batches">
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={thClass}>Lot</th>
                <th className={thClass}>Batch</th>
                <th className={thClass}>Qty</th>
                <th className={thClass}>Expires</th>
                <th className={thClass}>Status</th>
                <th className={thClass}>COA</th>
              </tr>
            </thead>
            <tbody>
              {sku.lots.map((lot) => {
                const coa = lot.documents.find((document) => document.isCoa);
                return (
                  <tr key={lot.id}>
                    <td className={tdClass}>
                      <code className="text-xs">{lot.lotNumber}</code>
                    </td>
                    <td className={tdClass}>{lot.batchNumber ?? "—"}</td>
                    <td className={tdClass}>{lot.quantity}</td>
                    <td className={tdClass}>
                      {lot.expirationDate?.toISOString().slice(0, 10) ?? "—"}
                    </td>
                    <td className={tdClass}>
                      <StatusBadge status={lot.status} />
                    </td>
                    <td className={tdClass}>
                      {coa ? (
                        <a href={coa.url} className="underline" target="_blank" rel="noreferrer">
                          {coa.name}
                        </a>
                      ) : (
                        <form action={addDocumentAction} className="flex gap-2">
                          <input type="hidden" name="lotId" value={lot.id} />
                          <input type="hidden" name="skuId" value={sku.id} />
                          <input type="hidden" name="isCoa" value="on" />
                          <input type="hidden" name="returnTo" value={returnTo} />
                          <input
                            name="name"
                            placeholder="COA name"
                            className={`${inputClass} w-32`}
                          />
                          <input
                            name="url"
                            placeholder="COA URL"
                            className={`${inputClass} w-44`}
                          />
                          <button className={secondaryButtonClass}>Attach</button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
              {sku.lots.length === 0 ? (
                <tr>
                  <td colSpan={6} className={`${tdClass} text-slate-500`}>
                    No lots recorded.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
          <form
            action={upsertLotAction}
            className="mt-4 grid max-w-3xl grid-cols-2 gap-3 md:grid-cols-4"
          >
            <input type="hidden" name="skuId" value={sku.id} />
            <input name="lotNumber" required placeholder="Lot number" className={inputClass} />
            <input name="batchNumber" placeholder="Batch number" className={inputClass} />
            <input
              name="quantity"
              type="number"
              min="0"
              placeholder="Quantity"
              className={inputClass}
            />
            <select
              name="status"
              defaultValue="ACTIVE"
              className="rounded-md border border-slate-300 px-2 py-2 text-sm"
            >
              {["ACTIVE", "QUARANTINED", "CONSUMED", "EXPIRED"].map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
            <label className="text-xs text-slate-500">
              Manufactured
              <input name="manufacturedDate" type="date" className={`${inputClass} mt-1`} />
            </label>
            <label className="text-xs text-slate-500">
              Expires
              <input name="expirationDate" type="date" className={`${inputClass} mt-1`} />
            </label>
            <input
              name="storageInstructions"
              placeholder="Storage instructions"
              className={`${inputClass} col-span-2`}
            />
            <button className={`${buttonClass} col-span-2`}>
              Add / update lot
            </button>
          </form>
        </Card>
      ) : null}

      <Card title="Documents">
        <ul className="space-y-1 text-sm">
          {sku.documents.map((document) => (
            <li key={document.id}>
              <a href={document.url} className="underline" target="_blank" rel="noreferrer">
                {document.name}
              </a>
              {document.isCoa ? (
                <span className="ml-2 text-xs text-slate-500">COA</span>
              ) : null}
            </li>
          ))}
          {sku.documents.length === 0 ? (
            <li className="text-slate-500">No documents.</li>
          ) : null}
        </ul>
        <form action={addDocumentAction} className="mt-3 flex max-w-2xl flex-wrap gap-3">
          <input type="hidden" name="skuId" value={sku.id} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <input name="name" required placeholder="Document name" className={`${inputClass} flex-1`} />
          <input name="url" required placeholder="URL" className={`${inputClass} flex-1`} />
          <label className="flex items-center gap-1 text-sm">
            <input type="checkbox" name="isCoa" /> COA
          </label>
          <button className={buttonClass}>Add</button>
        </form>
      </Card>

      <Card title="Customer restrictions (this SKU)">
        <ul className="space-y-2 text-sm">
          {sku.restrictions.map((restriction) => (
            <li key={restriction.id} className="flex items-center gap-3">
              <span>
                Denied to{" "}
                <span className="font-medium">
                  {restriction.organization.legalName}
                </span>
                {restriction.reason ? ` — ${restriction.reason}` : ""}
              </span>
              <form action={removeRestrictionAction}>
                <input type="hidden" name="restrictionId" value={restriction.id} />
                <input type="hidden" name="returnTo" value={returnTo} />
                <button className={secondaryButtonClass}>Remove</button>
              </form>
            </li>
          ))}
          {sku.restrictions.length === 0 ? (
            <li className="text-slate-500">No restrictions.</li>
          ) : null}
        </ul>
        {organizations.length ? (
          <form action={addRestrictionAction} className="mt-4 flex max-w-xl flex-wrap gap-3">
            <input type="hidden" name="skuId" value={sku.id} />
            <input type="hidden" name="returnTo" value={returnTo} />
            <select
              name="customerOrgId"
              required
              className="flex-1 rounded-md border border-slate-300 px-2 py-2 text-sm"
            >
              <option value="">Deny to customer…</option>
              {organizations.map((organization) => (
                <option key={organization.id} value={organization.id}>
                  {organization.legalName}
                </option>
              ))}
            </select>
            <input name="reason" placeholder="Reason (optional)" className={inputClass} />
            <button className={buttonClass}>Add restriction</button>
          </form>
        ) : null}
      </Card>
    </div>
  );
}
