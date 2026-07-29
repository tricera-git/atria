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
  addComplementaryAction,
  addDocumentAction,
  addImageAction,
  addRestrictionAction,
  createSkuAction,
  removeComplementaryAction,
  removeImageAction,
  removeRestrictionAction,
  updateFamilyAction,
  upsertLotAction,
} from "../actions";

const STATUS_OPTIONS = [
  "ACTIVE",
  "HIDDEN",
  "COMING_SOON",
  "BACKORDERED",
  "DISCONTINUED",
  "RESTRICTED",
  "OUT_OF_STOCK",
];

export default async function FamilyEditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ familyId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaff("catalog:manage");
  const { familyId } = await params;
  const query = await searchParams;

  const family = await prisma.productFamily.findFirst({
    where: { id: familyId, tenantId: ctx.tenant.id },
    include: {
      skus: { orderBy: [{ sortOrder: "asc" }, { basePrice: "asc" }] },
      tagAssignments: { include: { tag: true } },
      synonyms: true,
      ingredients: { include: { ingredient: true } },
      restrictions: { include: { organization: true, sku: true } },
      lots: {
        orderBy: { createdAt: "desc" },
        include: { sku: true, documents: true },
      },
      documents: true,
      images: { orderBy: { sortOrder: "asc" } },
    },
  });
  if (!family) notFound();
  const familyReturnTo = `/admin/catalog/${familyId}`;

  const [organizations, tiers, otherFamilies, complementaryLinks] =
    await Promise.all([
      prisma.customerOrganization.findMany({
        where: { tenantId: ctx.tenant.id },
        orderBy: { legalName: "asc" },
      }),
      prisma.tier.findMany({
        where: { tenantId: ctx.tenant.id },
        orderBy: { rank: "asc" },
      }),
      prisma.productFamily.findMany({
        where: { tenantId: ctx.tenant.id, id: { not: familyId } },
        orderBy: { name: "asc" },
      }),
      prisma.complementaryProduct.findMany({
        where: { familyId },
        include: { recommended: true },
      }),
    ]);
  const canControlPricing = ctx.can("pricing:control");

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/catalog" className="text-sm text-slate-500 underline">
          ← Catalog
        </Link>
        <div className="mt-1 flex items-center gap-3">
          <h1 className="text-[22px] font-bold tracking-tight">{family.name}</h1>
          <StatusBadge status={family.status.replace("_", " ")} />
        </div>
      </div>
      <ErrorNotice message={query.error} />

      <Card title="Family details, tags, synonyms, ingredients">
        <form action={updateFamilyAction} className="max-w-2xl space-y-3">
          <input type="hidden" name="familyId" value={family.id} />
          <div className="flex gap-3">
            <label className="flex-1 text-xs font-medium text-slate-600">
              Family name
              <input
                name="name"
                defaultValue={family.name}
                className={`${inputClass} mt-1`}
              />
            </label>
            <label className="text-xs font-medium text-slate-600">
              Status
              <select
                name="status"
                defaultValue={family.status}
                className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-2 text-sm"
              >
                {STATUS_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {status.replace("_", " ")}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block text-xs font-medium text-slate-600">
            Description
            <textarea
              name="description"
              rows={2}
              defaultValue={family.description ?? ""}
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Tags (comma-separated)
            <input
              name="tags"
              defaultValue={family.tagAssignments
                .map((assignment) => assignment.tag.name)
                .join(", ")}
              placeholder="e.g. BPC157, recovery"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Search synonyms (comma-separated)
            <input
              name="synonyms"
              defaultValue={family.synonyms.map((synonym) => synonym.term).join(", ")}
              placeholder="e.g. TB500, Thymosin Beta-4"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Ingredients (comma-separated)
            <input
              name="ingredients"
              defaultValue={family.ingredients
                .map((assignment) => assignment.ingredient.name)
                .join(", ")}
              placeholder="e.g. BPC-157"
              className={`${inputClass} mt-1`}
            />
          </label>
          <button className={buttonClass}>Save family</button>
        </form>
      </Card>

      <Card title="Variants / SKUs">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Name</th>
              <th className={thClass}>Code</th>
              <th className={thClass}>Strength</th>
              <th className={thClass}>Price</th>
              <th className={thClass}>Qty on hand</th>
              <th className={thClass}>Status</th>
            </tr>
          </thead>
          <tbody>
            {family.skus.map((sku) => (
              <tr key={sku.id}>
                <td className={tdClass}>
                  <Link
                    href={`/admin/catalog/sku/${sku.id}`}
                    className="font-medium underline"
                  >
                    {sku.name}
                  </Link>
                </td>
                <td className={tdClass}>
                  <code className="text-xs">{sku.skuCode}</code>
                </td>
                <td className={tdClass}>{sku.strength ?? "—"}</td>
                <td className={tdClass}>${Number(sku.basePrice).toFixed(2)}</td>
                <td className={tdClass}>{sku.quantityOnHand}</td>
                <td className={tdClass}>
                  <StatusBadge status={sku.status.replace("_", " ")} />
                </td>
              </tr>
            ))}
            {family.skus.length === 0 ? (
              <tr>
                <td colSpan={6} className={`${tdClass} text-slate-500`}>
                  No SKUs yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        <form
          action={createSkuAction}
          className="mt-4 grid max-w-3xl grid-cols-2 gap-3 md:grid-cols-4"
        >
          <input type="hidden" name="familyId" value={family.id} />
          <label className="col-span-2 text-xs font-medium text-slate-600">
            Display name
            <input
              name="name"
              required
              placeholder={`e.g. ${family.name} 10mg`}
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            SKU code
            <input
              name="skuCode"
              required
              placeholder="e.g. BPC157-10MG"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Variant label
            <input
              name="variantLabel"
              placeholder="e.g. 10mg"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Strength
            <input
              name="strength"
              placeholder="e.g. 10mg"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Vial size
            <input
              name="vialSize"
              placeholder="e.g. 3ml"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Qty on hand
            <input
              name="quantityOnHand"
              type="number"
              min="0"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Standard price $
            <input
              name="basePrice"
              required
              type="number"
              step="0.01"
              min="0"
              className={`${inputClass} mt-1`}
            />
          </label>
          {canControlPricing
            ? tiers.map((tier) => (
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
                    placeholder="uses standard"
                    className={`${inputClass} mt-1`}
                  />
                </label>
              ))
            : null}
          <button className={`${buttonClass} col-span-2 self-end`}>
            Add SKU
          </button>
        </form>
      </Card>

      <Card title="Lots / batches (shared across variants)">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Lot</th>
              <th className={thClass}>Variant</th>
              <th className={thClass}>Batch</th>
              <th className={thClass}>Qty</th>
              <th className={thClass}>Expires</th>
              <th className={thClass}>Status</th>
              <th className={thClass}>COA</th>
            </tr>
          </thead>
          <tbody>
            {family.lots.map((lot) => {
              const coa = lot.documents.find((document) => document.isCoa);
              return (
                <tr key={lot.id}>
                  <td className={tdClass}>
                    <code className="text-xs">{lot.lotNumber}</code>
                  </td>
                  <td className={tdClass}>
                    {lot.sku?.variantLabel ?? lot.sku?.name ?? "All variants"}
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
                      <a
                        href={coa.url}
                        className="underline"
                        target="_blank"
                        rel="noreferrer"
                      >
                        {coa.name}
                      </a>
                    ) : (
                      <form action={addDocumentAction} className="flex gap-2">
                        <input type="hidden" name="lotId" value={lot.id} />
                        <input
                          type="hidden"
                          name="familyId"
                          value={family.id}
                        />
                        <input type="hidden" name="isCoa" value="on" />
                        <input
                          type="hidden"
                          name="returnTo"
                          value={familyReturnTo}
                        />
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
            {family.lots.length === 0 ? (
              <tr>
                <td colSpan={7} className={`${tdClass} text-slate-500`}>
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
          <input type="hidden" name="familyId" value={family.id} />
          <label className="text-xs font-medium text-slate-600">
            Lot number
            <input
              name="lotNumber"
              required
              placeholder="e.g. LOT-2406-A"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Variant
            <select
              name="skuId"
              className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2 text-sm"
            >
              <option value="">All variants</option>
              {family.skus.map((sku) => (
                <option key={sku.id} value={sku.id}>
                  {sku.variantLabel ?? sku.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600">
            Batch number
            <input
              name="batchNumber"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Quantity
            <input
              name="quantity"
              type="number"
              min="0"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Status
            <select
              name="status"
              defaultValue="ACTIVE"
              className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2 text-sm"
            >
              {["ACTIVE", "QUARANTINED", "CONSUMED", "EXPIRED"].map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600">
            Manufactured
            <input
              name="manufacturedDate"
              type="date"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Expires
            <input
              name="expirationDate"
              type="date"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Storage instructions
            <input
              name="storageInstructions"
              className={`${inputClass} mt-1`}
            />
          </label>
          <button className={`${buttonClass} col-span-2`}>
            Add / update lot
          </button>
        </form>
        <p className="mt-2 text-xs text-slate-500">
          Re-using an existing lot number updates that lot. COAs attach per lot
          and cover every variant in it.
        </p>
      </Card>

      <Card title="Documents (family-wide)">
        <ul className="space-y-1 text-sm">
          {family.documents
            .filter((document) => !document.lotId)
            .map((document) => (
              <li key={document.id}>
                <a
                  href={document.url}
                  className="underline"
                  target="_blank"
                  rel="noreferrer"
                >
                  {document.name}
                </a>
                {document.isCoa ? (
                  <span className="ml-2 text-xs text-slate-500">COA</span>
                ) : null}
              </li>
            ))}
          {family.documents.filter((document) => !document.lotId).length ===
          0 ? (
            <li className="text-slate-500">No family documents.</li>
          ) : null}
        </ul>
        <form
          action={addDocumentAction}
          className="mt-3 flex max-w-2xl flex-wrap gap-3"
        >
          <input type="hidden" name="familyId" value={family.id} />
          <input type="hidden" name="returnTo" value={familyReturnTo} />
          <label className="flex-1 text-xs font-medium text-slate-600">
            Document name
            <input name="name" required className={`${inputClass} mt-1`} />
          </label>
          <label className="flex-1 text-xs font-medium text-slate-600">
            URL
            <input name="url" required className={`${inputClass} mt-1`} />
          </label>
          <button className={`${buttonClass} self-end`}>Add document</button>
        </form>
      </Card>

      <Card title="Images">
        <div className="flex flex-wrap gap-3">
          {family.images.map((image) => (
            <figure key={image.id} className="w-32">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={image.url}
                alt={image.altText ?? family.name}
                className="h-24 w-32 rounded-md border border-slate-200 object-cover"
              />
              <figcaption className="mt-1 flex items-center justify-between text-xs text-slate-500">
                <span className="truncate">{image.altText ?? "—"}</span>
                <form action={removeImageAction}>
                  <input type="hidden" name="imageId" value={image.id} />
                  <input
                    type="hidden"
                    name="returnTo"
                    value={familyReturnTo}
                  />
                  <button className="underline">Remove</button>
                </form>
              </figcaption>
            </figure>
          ))}
          {family.images.length === 0 ? (
            <p className="text-sm text-slate-500">No images yet.</p>
          ) : null}
        </div>
        <form
          action={addImageAction}
          className="mt-4 flex max-w-2xl flex-wrap gap-3"
        >
          <input type="hidden" name="familyId" value={family.id} />
          <input type="hidden" name="returnTo" value={familyReturnTo} />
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

      <Card title="Complementary products (shown as 'Pairs well with')">
        <ul className="space-y-1 text-sm">
          {complementaryLinks.map((link) => (
            <li key={link.id} className="flex items-center gap-3">
              <span className="font-medium">{link.recommended.name}</span>
              <form action={removeComplementaryAction}>
                <input type="hidden" name="linkId" value={link.id} />
                <input type="hidden" name="familyId" value={family.id} />
                <button className="text-xs text-slate-500 underline">
                  Remove
                </button>
              </form>
            </li>
          ))}
          {complementaryLinks.length === 0 ? (
            <li className="text-slate-500">No recommendations configured.</li>
          ) : null}
        </ul>
        {otherFamilies.length ? (
          <form
            action={addComplementaryAction}
            className="mt-3 flex max-w-md gap-3"
          >
            <input type="hidden" name="familyId" value={family.id} />
            <select
              name="recommendedFamilyId"
              required
              className="flex-1 rounded-md border border-slate-300 px-2 py-2 text-sm"
            >
              <option value="">Recommend family…</option>
              {otherFamilies.map((other) => (
                <option key={other.id} value={other.id}>
                  {other.name}
                </option>
              ))}
            </select>
            <button className={buttonClass}>Add</button>
          </form>
        ) : null}
      </Card>

      <Card title="Customer restrictions (family-wide)">
        <ul className="space-y-2 text-sm">
          {family.restrictions
            .filter((restriction) => !restriction.skuId)
            .map((restriction) => (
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
                  <input
                    type="hidden"
                    name="returnTo"
                    value={`/admin/catalog/${family.id}`}
                  />
                  <button className={secondaryButtonClass}>Remove</button>
                </form>
              </li>
            ))}
          {family.restrictions.filter((r) => !r.skuId).length === 0 ? (
            <li className="text-slate-500">
              No family-wide restrictions — available to all approved customers.
            </li>
          ) : null}
        </ul>
        {organizations.length ? (
          <form
            action={addRestrictionAction}
            className="mt-4 flex max-w-xl flex-wrap gap-3"
          >
            <input type="hidden" name="familyId" value={family.id} />
            <input
              type="hidden"
              name="returnTo"
              value={`/admin/catalog/${family.id}`}
            />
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
