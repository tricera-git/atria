import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { Card } from "@/components/ui";
import { PoForm } from "../po-form";

export default async function NewPurchaseOrderPage() {
  const ctx = await requireTenantStaff("catalog:manage");
  const [vendors, skus] = await Promise.all([
    prisma.vendor.findMany({
      where: { tenantId: ctx.tenant.id, isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.productSKU.findMany({
      where: { tenantId: ctx.tenant.id, isBundle: false },
      orderBy: { name: "asc" },
    }),
  ]);

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">
          New Purchase Order
        </h1>
        <p className="mt-1 text-[13px] text-brand-muted">
          Draft a PO against a vendor; mark it sent, then receive stock against
          it as it arrives.
        </p>
      </div>
      {vendors.length === 0 ? (
        <Card>
          <p className="text-[13px] text-brand-muted">
            Add a vendor first on the{" "}
            <Link href="/admin/purchasing/vendors" className="underline">
              Vendors page
            </Link>
            .
          </p>
        </Card>
      ) : (
        <Card>
          <PoForm
            vendors={vendors.map((vendor) => ({
              id: vendor.id,
              name: vendor.name,
            }))}
            skus={skus.map((sku) => ({
              id: sku.id,
              label: `${sku.skuCode} — ${sku.name}`,
            }))}
          />
        </Card>
      )}
    </div>
  );
}
