"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { createQuote } from "@/server/quotes";
import { CheckoutError, placeOrder } from "@/server/checkout";
import { setCartItem } from "@/server/cart";

function isRedirect(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    String((error as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")
  );
}

function errorRedirect(path: string, error: unknown): never {
  const message =
    error instanceof Error ? error.message : "Something went wrong.";
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}

// Sales visibility (§32): reps see only their assigned accounts unless they
// hold broader customer permissions.
async function assertOrgAccess(
  ctx: Awaited<ReturnType<typeof requireTenantStaff>>,
  customerOrgId: string,
) {
  const org = await prisma.customerOrganization.findFirst({
    where: { id: customerOrgId, tenantId: ctx.tenant.id },
  });
  if (!org) throw new Error("Customer not found.");
  if (!ctx.can("customers:manage") && org.assignedSalesRepId !== ctx.user.id) {
    throw new Error("This account is not assigned to you.");
  }
  return org;
}

function readItems(formData: FormData): { skuId: string; quantity: number }[] {
  const skuIds = formData.getAll("itemSkuId").map(String);
  const quantities = formData.getAll("itemQty").map(Number);
  return skuIds
    .map((skuId, index) => ({ skuId, quantity: quantities[index] || 0 }))
    .filter((item) => item.skuId && item.quantity > 0);
}

export async function createQuoteAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("quotes:manage");
  const customerOrgId = String(formData.get("customerOrgId") ?? "");
  try {
    await assertOrgAccess(ctx, customerOrgId);
    const headerStore = await headers();
    const host = headerStore.get("host") ?? "localhost:3000";
    const protocol = process.env.NODE_ENV === "production" ? "https" : "http";
    await createQuote({
      tenantId: ctx.tenant.id,
      customerOrgId,
      createdById: ctx.user.id,
      message: String(formData.get("message") ?? ""),
      items: readItems(formData),
      baseUrl: `${protocol}://${host}`,
    });
    redirect(`/admin/sales/${customerOrgId}?sent=1`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/sales/${customerOrgId}`, error);
  }
}

// Rep-entered order (§31, AUTOMATIC approval mode): builds the rep's cart for
// the org and places the order with the org's default addresses and payment
// method. The rep is the recorded actor and attribution target (§33).
export async function placeRepOrderAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("sales_orders:manage");
  const customerOrgId = String(formData.get("customerOrgId") ?? "");
  try {
    await assertOrgAccess(ctx, customerOrgId);
    const items = readItems(formData);
    if (items.length === 0) throw new Error("Add at least one item.");

    const [shipping, billing, method] = await Promise.all([
      prisma.customerAddress.findFirst({
        where: { tenantId: ctx.tenant.id, customerOrgId, isActive: true },
        orderBy: [{ isDefaultShipping: "desc" }, { createdAt: "asc" }],
      }),
      prisma.customerAddress.findFirst({
        where: { tenantId: ctx.tenant.id, customerOrgId, isActive: true },
        orderBy: [{ isDefaultBilling: "desc" }, { createdAt: "asc" }],
      }),
      prisma.paymentMethod.findFirst({
        where: { tenantId: ctx.tenant.id, customerOrgId, status: "ACTIVE" },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      }),
    ]);
    if (!shipping || !billing) {
      throw new Error("The customer has no address on file.");
    }
    if (!method) {
      throw new Error("The customer has no approved payment method on file.");
    }

    // Reset the rep's working cart for this org, then fill it
    const existing = await prisma.cart.findFirst({
      where: {
        tenantId: ctx.tenant.id,
        customerOrgId,
        createdByUserId: ctx.user.id,
        status: "ACTIVE",
      },
      include: { items: true },
    });
    for (const item of existing?.items ?? []) {
      await setCartItem(
        ctx.tenant.id,
        customerOrgId,
        ctx.user.id,
        item.skuId,
        0,
      );
    }
    for (const item of items) {
      await setCartItem(
        ctx.tenant.id,
        customerOrgId,
        ctx.user.id,
        item.skuId,
        item.quantity,
      );
    }

    const placed = await placeOrder({
      tenantId: ctx.tenant.id,
      customerOrgId,
      userId: ctx.user.id,
      shippingAddressId: shipping.id,
      billingAddressId: billing.id,
      paymentMethodId: method.id,
      poNumber: String(formData.get("poNumber") ?? ""),
      repUserId: ctx.user.id,
    });
    revalidatePath(`/admin/sales/${customerOrgId}`);
    redirect(`/admin/orders/${placed.orderId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    if (error instanceof CheckoutError) {
      errorRedirect(`/admin/sales/${customerOrgId}`, error);
    }
    errorRedirect(`/admin/sales/${customerOrgId}`, error);
  }
}
