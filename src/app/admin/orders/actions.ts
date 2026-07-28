"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireTenantStaff } from "@/server/context";
import {
  completeCancellation,
  completeReturn,
  createShipment,
  decideReturn,
  declineCancellation,
  issueRefund,
  markShipmentDelivered,
} from "@/server/fulfillment";
import { grantStoreCredit } from "@/server/store-credit";
import type { ReturnResolution } from "@/generated/prisma/client";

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

export async function createShipmentAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("fulfillment:manage");
  const orderId = String(formData.get("orderId") ?? "");
  try {
    const orderItemIds = formData.getAll("shipItemId").map(String);
    const quantities = formData.getAll("shipQty").map(Number);
    const lotIds = formData.getAll("shipLotId").map(String);
    await createShipment({
      tenantId: ctx.tenant.id,
      orderId,
      carrier: String(formData.get("carrier") ?? ""),
      trackingNumber: String(formData.get("trackingNumber") ?? ""),
      note: String(formData.get("note") ?? ""),
      items: orderItemIds.map((orderItemId, index) => ({
        orderItemId,
        quantity: quantities[index] || 0,
        lotId: lotIds[index] || undefined,
      })),
      actorUserId: ctx.user.id,
    });
    revalidatePath(`/admin/orders/${orderId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/orders/${orderId}`, error);
  }
}

export async function markDeliveredAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("fulfillment:manage");
  const orderId = String(formData.get("orderId") ?? "");
  try {
    await markShipmentDelivered(
      ctx.tenant.id,
      String(formData.get("shipmentId") ?? ""),
      ctx.user.id,
    );
    revalidatePath(`/admin/orders/${orderId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/orders/${orderId}`, error);
  }
}

export async function declineCancellationAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("fulfillment:manage");
  const orderId = String(formData.get("orderId") ?? "");
  try {
    await declineCancellation(
      ctx.tenant.id,
      String(formData.get("requestId") ?? ""),
      String(formData.get("note") ?? ""),
      ctx.user.id,
    );
    revalidatePath(`/admin/orders/${orderId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/orders/${orderId}`, error);
  }
}

export async function completeCancellationAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("refunds:manage");
  const orderId = String(formData.get("orderId") ?? "");
  try {
    await completeCancellation({
      tenantId: ctx.tenant.id,
      orderId,
      requestId: String(formData.get("requestId") ?? "") || undefined,
      resolution: String(
        formData.get("resolution") ?? "REFUND",
      ) as ReturnResolution,
      actorUserId: ctx.user.id,
    });
    revalidatePath(`/admin/orders/${orderId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/orders/${orderId}`, error);
  }
}

export async function decideReturnAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("fulfillment:manage");
  const orderId = String(formData.get("orderId") ?? "");
  try {
    await decideReturn({
      tenantId: ctx.tenant.id,
      returnId: String(formData.get("returnId") ?? ""),
      approve: formData.get("approve") === "true",
      note: String(formData.get("note") ?? ""),
      actorUserId: ctx.user.id,
    });
    revalidatePath(`/admin/orders/${orderId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/orders/${orderId}`, error);
  }
}

export async function completeReturnAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("refunds:manage");
  const orderId = String(formData.get("orderId") ?? "");
  try {
    await completeReturn({
      tenantId: ctx.tenant.id,
      returnId: String(formData.get("returnId") ?? ""),
      restock: formData.get("restock") === "on",
      actorUserId: ctx.user.id,
    });
    revalidatePath(`/admin/orders/${orderId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/orders/${orderId}`, error);
  }
}

export async function manualRefundAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("refunds:manage");
  const orderId = String(formData.get("orderId") ?? "");
  try {
    await issueRefund({
      tenantId: ctx.tenant.id,
      orderId,
      amount: String(formData.get("amount") ?? "0"),
      reason: String(formData.get("reason") ?? "Manual refund"),
      actorUserId: ctx.user.id,
    });
    revalidatePath(`/admin/orders/${orderId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/orders/${orderId}`, error);
  }
}

export async function grantCreditAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("store_credit:manage");
  const customerOrgId = String(formData.get("customerOrgId") ?? "");
  try {
    await grantStoreCredit({
      tenantId: ctx.tenant.id,
      customerOrgId,
      amount: String(formData.get("amount") ?? "0"),
      type: "MANUAL",
      note: String(formData.get("note") ?? ""),
      actorUserId: ctx.user.id,
    });
    revalidatePath(`/admin/customers/${customerOrgId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/customers/${customerOrgId}`, error);
  }
}
