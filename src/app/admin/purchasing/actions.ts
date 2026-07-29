"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireTenantStaff } from "@/server/context";
import {
  createPurchaseOrder,
  createVendor,
  receivePurchaseOrder,
  setPurchaseOrderStatus,
  setVendorActive,
} from "@/server/purchasing";

function isRedirect(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    String((error as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")
  );
}

export async function createVendorAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("catalog:manage");
  try {
    await createVendor(
      ctx.tenant.id,
      {
        name: String(formData.get("name") ?? ""),
        contactName: String(formData.get("contactName") ?? ""),
        email: String(formData.get("email") ?? ""),
        phone: String(formData.get("phone") ?? ""),
        address: String(formData.get("address") ?? ""),
        notes: String(formData.get("notes") ?? ""),
      },
      ctx.user.id,
    );
    revalidatePath("/admin/purchasing/vendors");
  } catch (error) {
    if (isRedirect(error)) throw error;
    const message =
      error instanceof Error ? error.message : "Something went wrong.";
    redirect(`/admin/purchasing/vendors?error=${encodeURIComponent(message)}`);
  }
}

export async function toggleVendorAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("catalog:manage");
  await setVendorActive(
    ctx.tenant.id,
    String(formData.get("vendorId") ?? ""),
    formData.get("isActive") === "true",
    ctx.user.id,
  );
  revalidatePath("/admin/purchasing/vendors");
}

// Client-invoked: the PO form manages dynamic line rows.
export async function createPoAction(input: {
  vendorId: string;
  expectedAt: string;
  notes: string;
  items: { skuId: string; quantity: number; unitCost: string }[];
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    const ctx = await requireTenantStaff("catalog:manage");
    const { id } = await createPurchaseOrder(
      ctx.tenant.id,
      {
        vendorId: input.vendorId,
        expectedAt: input.expectedAt ? new Date(input.expectedAt) : null,
        notes: input.notes,
        items: input.items,
      },
      ctx.user.id,
    );
    revalidatePath("/admin/purchasing");
    return { ok: true, id };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not create PO.",
    };
  }
}

export async function setPoStatusAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("catalog:manage");
  const poId = String(formData.get("poId") ?? "");
  try {
    await setPurchaseOrderStatus(
      ctx.tenant.id,
      poId,
      String(formData.get("status") ?? "SENT") as "SENT" | "CANCELLED",
      ctx.user.id,
    );
    revalidatePath(`/admin/purchasing/${poId}`);
    revalidatePath("/admin/purchasing");
  } catch (error) {
    if (isRedirect(error)) throw error;
    const message =
      error instanceof Error ? error.message : "Something went wrong.";
    redirect(`/admin/purchasing/${poId}?error=${encodeURIComponent(message)}`);
  }
}

export async function receivePoAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("catalog:manage");
  const poId = String(formData.get("poId") ?? "");
  try {
    const receipts: { itemId: string; quantity: number; lotNumber?: string }[] =
      [];
    for (const [key, value] of formData.entries()) {
      if (key.startsWith("qty_")) {
        const itemId = key.slice(4);
        const quantity = Number(value);
        if (quantity > 0) {
          receipts.push({
            itemId,
            quantity,
            lotNumber: String(formData.get(`lot_${itemId}`) ?? ""),
          });
        }
      }
    }
    await receivePurchaseOrder(ctx.tenant.id, poId, receipts, ctx.user.id);
    revalidatePath(`/admin/purchasing/${poId}`);
    revalidatePath("/admin/purchasing");
    revalidatePath("/admin/catalog");
  } catch (error) {
    if (isRedirect(error)) throw error;
    const message =
      error instanceof Error ? error.message : "Something went wrong.";
    redirect(`/admin/purchasing/${poId}?error=${encodeURIComponent(message)}`);
  }
}
