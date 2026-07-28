"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireTenantStaff } from "@/server/context";
import { setOrderStatus } from "@/server/orders";
import type { OrderStatus } from "@/generated/prisma/client";

export async function setOrderStatusAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("fulfillment:manage");
  const orderId = String(formData.get("orderId") ?? "");
  try {
    await setOrderStatus(
      ctx.tenant.id,
      orderId,
      String(formData.get("status") ?? "") as OrderStatus,
      ctx.user.id,
    );
    revalidatePath(`/admin/orders/${orderId}`);
    revalidatePath("/admin/orders");
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "digest" in error &&
      String((error as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")
    ) {
      throw error;
    }
    const message =
      error instanceof Error ? error.message : "Something went wrong.";
    redirect(`/admin/orders/${orderId}?error=${encodeURIComponent(message)}`);
  }
}
