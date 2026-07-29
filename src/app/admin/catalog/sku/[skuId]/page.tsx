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
} from "@/components/ui";
import {
  addDocumentAction,
  addImageAction,
  addRestrictionAction,
  removeImageAction,
  removeRestrictionAction,
  updateSkuAction,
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
      documents: { where: { lotId: null } },
      restrictions: { include: { organization: true } },
      tierPrices: true,
      images: { orderBy: { sortOrder: "asc" } },
    },
  });
  if (!sku) notFound();

  const [organizations, tiers] = await Promise.all([
    prisma.customerOrganization.findMany({
      where: { tenantId: ctx.tenant.id },
      orderBy: { legalName: "asc" },
    }),
    prisma.tier.findMany({
      where: { tenantId: ctx.tenant.id },
      orderBy: { rank: "asc" },
    }),
  ]);
  const returnTo = `/admin/catalog/sku/${sku.id}`;
  const canControlPricing = ctx.can("pricing:control");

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
          <h1 className="text-[22px] font-bold tracking-tight">{sku.name}</h1>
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
          <label className="col-span-2 text-xs font-medium text-slate-600">
            Display name
            <input
              name="name"
              defaultValue={sku.name}
              placeholder="e.g. TB-500 10mg"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Variant label
            <input
              name="variantLabel"
              defaultValue={sku.variantLabel ?? ""}
              placeholder="e.g. 10mg"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Status
            <select
              name="status"
              defaultValue={sku.status}
              className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2 text-sm"
            >
              {STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>
                  {status.replace("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600">
            Strength
            <input
              name="strength"
              defaultValue={sku.strength ?? ""}
              placeholder="e.g. 10mg"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Vial size
            <input
              name="vialSize"
              defaultValue={sku.vialSize ?? ""}
              placeholder="e.g. 3ml"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Minimum quantity
            <input
              name="minQuantity"
              type="number"
              min="1"
              defaultValue={sku.minQuantity}
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Qty on hand
            <input
              name="quantityOnHand"
              type="number"
              min="0"
              defaultValue={sku.quantityOnHand}
              className={`${inputClass} mt-1`}
            />
          </label>
          <div className="col-span-2 mt-1 border-t border-slate-100 pt-3 md:col-span-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Prices (blank tier = uses standard price)
            </div>
          </div>
          <label className="text-xs font-medium text-slate-600">
            Standard price $
            <input
              name="basePrice"
              type="number"
              step="0.01"
              min="0"
              defaultValue={Number(sku.basePrice).toFixed(2)}
              className={`${inputClass} mt-1`}
            />
          </label>
          {canControlPricing && tiers.map((tier) => {
            const tierPrice = sku.tierPrices.find(
              (price) => price.tierId === tier.id,
            );
            return (
              <label
                key={tier.id}
                className="text-xs font-medium text-slate-600"
              >
                {tier.name} price $
                <input type="hidden" name="tierId" value={tier.id} />
                <input
                  name="tierPrice"
                  type="number"
                  step="0.01"
                  min="0"
                  defaultValue={
                    tierPrice ? Number(tierPrice.price).toFixed(2) : ""
                  }
                  className={`${inputClass} mt-1`}
                />
              </label>
            );
          })}
          <button className={`${buttonClass} col-span-2 self-end`}>Save</button>
        </form>
        <p className="mt-2 text-xs text-slate-500">
          Price changes are audited and take effect immediately, including for
          items already in carts (checkout always reprices). Customer-specific
          negotiated prices live under Price Rules.
        </p>
      </Card>

      {!sku.isBundle && sku.familyId ? (
        <Card title="Lots / batches">
          <p className="text-sm text-slate-600">
            Lots are managed at the family level — variants share lot numbers
            and each lot&apos;s COA covers all of them. Manage lots on the{" "}
            <a href={`/admin/catalog/${sku.familyId}`} className="underline">
              {sku.family?.name} family page
            </a>
            .
          </p>
        </Card>
      ) : null}

      <Card title="Images (this variant)">
        <div className="flex flex-wrap gap-3">
          {sku.images.map((image) => (
            <figure key={image.id} className="w-32">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={image.url}
                alt={image.altText ?? sku.name}
                className="h-24 w-32 rounded-md border border-slate-200 object-cover"
              />
              <figcaption className="mt-1 flex items-center justify-between text-xs text-slate-500">
                <span className="truncate">{image.altText ?? "—"}</span>
                <form action={removeImageAction}>
                  <input type="hidden" name="imageId" value={image.id} />
                  <input type="hidden" name="returnTo" value={returnTo} />
                  <button className="underline">Remove</button>
                </form>
              </figcaption>
            </figure>
          ))}
          {sku.images.length === 0 ? (
            <p className="text-sm text-slate-500">No variant-specific images.</p>
          ) : null}
        </div>
        <form action={addImageAction} className="mt-4 flex max-w-2xl flex-wrap gap-3">
          <input type="hidden" name="skuId" value={sku.id} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <label className="flex-1 text-xs font-medium text-slate-600">
            Image URL
            <input name="url" required className={`${inputClass} mt-1`} />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Alt text
            <input name="altText" className={`${inputClass} mt-1`} />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Sort order
            <input
              name="sortOrder"
              type="number"
              defaultValue={0}
              className={`${inputClass} mt-1 w-24`}
            />
          </label>
          <button className={`${buttonClass} self-end`}>Add image</button>
        </form>
      </Card>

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
