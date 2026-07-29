import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import {
  Card,
  ErrorNotice,
  buttonClass,
  inputClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import { createVendorAction, toggleVendorAction } from "../actions";

export default async function VendorsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaff("catalog:manage");
  const params = await searchParams;
  const vendors = await prisma.vendor.findMany({
    where: { tenantId: ctx.tenant.id },
    include: { _count: { select: { purchaseOrders: true } } },
    orderBy: { name: "asc" },
  });

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-faint">
          <Link href="/admin/purchasing" className="hover:underline">
            Purchasing
          </Link>
        </p>
        <h1 className="text-[22px] font-bold tracking-tight">Vendors</h1>
      </div>
      <ErrorNotice message={params.error} />

      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Vendor</th>
              <th className={thClass}>Contact</th>
              <th className={thClass}>POs</th>
              <th className={thClass}>Status</th>
              <th className={thClass}></th>
            </tr>
          </thead>
          <tbody>
            {vendors.map((vendor) => (
              <tr key={vendor.id} className={vendor.isActive ? "" : "opacity-50"}>
                <td className={tdClass}>
                  <p className="font-medium">{vendor.name}</p>
                  {vendor.address ? (
                    <p className="text-[11px] text-brand-faint">
                      {vendor.address}
                    </p>
                  ) : null}
                </td>
                <td className={`${tdClass} text-[12px] text-brand-muted`}>
                  {[vendor.contactName, vendor.email, vendor.phone]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </td>
                <td className={`${tdClass} tnum`}>
                  {vendor._count.purchaseOrders}
                </td>
                <td className={`${tdClass} text-[12px]`}>
                  {vendor.isActive ? (
                    <span className="text-brand-green">active</span>
                  ) : (
                    <span className="text-brand-faint">disabled</span>
                  )}
                </td>
                <td className={tdClass}>
                  <form action={toggleVendorAction}>
                    <input type="hidden" name="vendorId" value={vendor.id} />
                    <input
                      type="hidden"
                      name="isActive"
                      value={vendor.isActive ? "false" : "true"}
                    />
                    <button className="text-[11px] text-brand-muted underline hover:text-brand-ink">
                      {vendor.isActive ? "Disable" : "Enable"}
                    </button>
                  </form>
                </td>
              </tr>
            ))}
            {vendors.length === 0 ? (
              <tr>
                <td colSpan={5} className={`${tdClass} text-brand-muted`}>
                  No vendors yet — add one below.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>

      <Card title="Add a vendor">
        <form action={createVendorAction} className="grid max-w-2xl gap-3 sm:grid-cols-2">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
            Vendor name *
            <input name="name" required className={`${inputClass} mt-1`} />
          </label>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
            Contact name
            <input name="contactName" className={`${inputClass} mt-1`} />
          </label>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
            Email
            <input name="email" type="email" className={`${inputClass} mt-1`} />
          </label>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
            Phone
            <input name="phone" className={`${inputClass} mt-1`} />
          </label>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted sm:col-span-2">
            Address
            <input name="address" className={`${inputClass} mt-1`} />
          </label>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted sm:col-span-2">
            Notes
            <input name="notes" className={`${inputClass} mt-1`} />
          </label>
          <div>
            <button className={buttonClass}>Add vendor</button>
          </div>
        </form>
      </Card>
    </div>
  );
}
