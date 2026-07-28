"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireCustomer } from "@/server/customer-context";
import { loadSavedCart, saveCartAs, setCartItem } from "@/server/cart";
import { addAddress, addPaymentMethod, removeAddress, removePaymentMethod } from "@/server/account";
import { CheckoutError, placeOrder } from "@/server/checkout";
import { reorder } from "@/server/orders";
import { requestCancellation, requestReturn } from "@/server/fulfillment";
import { acceptQuote } from "@/server/quotes";
import { submitTaxCertificate } from "@/server/tax-exemption";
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

export async function setCartItemAction(formData: FormData): Promise<void> {
  const ctx = await requireCustomer("orders:place");
  const returnTo = String(formData.get("returnTo") ?? "/portal/cart");
  try {
    await setCartItem(
      ctx.tenant.id,
      ctx.organization.id,
      ctx.user.id,
      String(formData.get("skuId") ?? ""),
      Number(formData.get("quantity") ?? 0) || 0,
    );
    revalidatePath("/portal/cart");
    if (formData.get("stay") !== "1") redirect("/portal/cart");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(returnTo, error);
  }
}

export async function saveCartAction(formData: FormData): Promise<void> {
  const ctx = await requireCustomer("orders:place");
  try {
    await saveCartAs(
      ctx.tenant.id,
      ctx.organization.id,
      ctx.user.id,
      String(formData.get("name") ?? ""),
    );
    revalidatePath("/portal/cart");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/portal/cart", error);
  }
}

export async function loadSavedCartAction(formData: FormData): Promise<void> {
  const ctx = await requireCustomer("orders:place");
  try {
    const skipped = await loadSavedCart(
      ctx.tenant.id,
      ctx.organization.id,
      ctx.user.id,
      String(formData.get("savedCartId") ?? ""),
    );
    revalidatePath("/portal/cart");
    if (skipped.length) {
      redirect(
        `/portal/cart?warning=${encodeURIComponent(`Unavailable, skipped: ${skipped.join(", ")}`)}`,
      );
    }
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/portal/cart", error);
  }
}

export async function addAddressAction(formData: FormData): Promise<void> {
  const ctx = await requireCustomer("addresses:manage");
  const returnTo = String(formData.get("returnTo") ?? "/portal/organization");
  try {
    await addAddress(
      ctx.tenant.id,
      ctx.organization.id,
      {
        label: String(formData.get("label") ?? ""),
        contactName: String(formData.get("contactName") ?? ""),
        phone: String(formData.get("phone") ?? ""),
        address1: String(formData.get("address1") ?? ""),
        address2: String(formData.get("address2") ?? ""),
        city: String(formData.get("city") ?? ""),
        state: String(formData.get("state") ?? ""),
        postalCode: String(formData.get("postalCode") ?? ""),
        isDefaultShipping: formData.get("isDefaultShipping") === "on",
        isDefaultBilling: formData.get("isDefaultBilling") === "on",
      },
      ctx.user.id,
    );
    revalidatePath(returnTo);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(returnTo, error);
  }
}

export async function removeAddressAction(formData: FormData): Promise<void> {
  const ctx = await requireCustomer("addresses:manage");
  try {
    await removeAddress(
      ctx.tenant.id,
      ctx.organization.id,
      String(formData.get("addressId") ?? ""),
      ctx.user.id,
    );
    revalidatePath("/portal/organization");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/portal/organization", error);
  }
}

export async function addPaymentMethodAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireCustomer("payment_methods:manage");
  const returnTo = String(formData.get("returnTo") ?? "/portal/organization");
  try {
    await addPaymentMethod(
      ctx.tenant.id,
      ctx.organization.id,
      {
        type: String(formData.get("type") ?? "CARD") as "CARD" | "ACH",
        token: String(formData.get("token") ?? "dev-token"),
        label: String(formData.get("label") ?? ""),
        last4: String(formData.get("last4") ?? "") || undefined,
        makeDefault: formData.get("makeDefault") === "on",
      },
      ctx.user.id,
    );
    revalidatePath(returnTo);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(returnTo, error);
  }
}

export async function removePaymentMethodAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireCustomer("payment_methods:manage");
  try {
    await removePaymentMethod(
      ctx.tenant.id,
      ctx.organization.id,
      String(formData.get("methodId") ?? ""),
      ctx.user.id,
    );
    revalidatePath("/portal/organization");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/portal/organization", error);
  }
}

export async function placeOrderAction(formData: FormData): Promise<void> {
  const ctx = await requireCustomer("orders:place");
  let placed: { orderId: string };
  try {
    placed = await placeOrder({
      tenantId: ctx.tenant.id,
      customerOrgId: ctx.organization.id,
      userId: ctx.user.id,
      shippingAddressId: String(formData.get("shippingAddressId") ?? ""),
      billingAddressId: String(formData.get("billingAddressId") ?? ""),
      paymentMethodId: String(formData.get("paymentMethodId") ?? ""),
      poNumber: String(formData.get("poNumber") ?? ""),
      redeemPoints: Number(formData.get("redeemPoints") ?? 0) || 0,
    });
  } catch (error) {
    if (isRedirect(error)) throw error;
    if (error instanceof CheckoutError) {
      errorRedirect("/portal/checkout", error);
    }
    errorRedirect("/portal/checkout", new Error("Something went wrong."));
  }
  redirect(`/portal/orders/${placed.orderId}?placed=1`);
}

export async function requestCancellationAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireCustomer("orders:place");
  const orderId = String(formData.get("orderId") ?? "");
  try {
    await requestCancellation({
      tenantId: ctx.tenant.id,
      customerOrgId: ctx.organization.id,
      orderId,
      userId: ctx.user.id,
      reason: String(formData.get("reason") ?? ""),
    });
    revalidatePath(`/portal/orders/${orderId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/portal/orders/${orderId}`, error);
  }
}

export async function requestReturnAction(formData: FormData): Promise<void> {
  const ctx = await requireCustomer("orders:place");
  const orderId = String(formData.get("orderId") ?? "");
  try {
    const orderItemIds = formData.getAll("returnItemId").map(String);
    const quantities = formData.getAll("returnQty").map(Number);
    await requestReturn({
      tenantId: ctx.tenant.id,
      customerOrgId: ctx.organization.id,
      orderId,
      userId: ctx.user.id,
      resolution: String(
        formData.get("resolution") ?? "REFUND",
      ) as ReturnResolution,
      reason: String(formData.get("reason") ?? ""),
      items: orderItemIds.map((orderItemId, index) => ({
        orderItemId,
        quantity: quantities[index] || 0,
      })),
    });
    revalidatePath(`/portal/orders/${orderId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/portal/orders/${orderId}`, error);
  }
}

export async function acceptQuoteAction(formData: FormData): Promise<void> {
  const ctx = await requireCustomer("orders:place");
  try {
    const skipped = await acceptQuote({
      tenantId: ctx.tenant.id,
      customerOrgId: ctx.organization.id,
      quoteId: String(formData.get("quoteId") ?? ""),
      userId: ctx.user.id,
    });
    revalidatePath("/portal/cart");
    redirect(
      skipped.length
        ? `/portal/cart?warning=${encodeURIComponent(`Unavailable, skipped: ${skipped.join(", ")}`)}`
        : "/portal/cart",
    );
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/portal", error);
  }
}

export async function submitTaxCertificateAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireCustomer("account:manage");
  try {
    await submitTaxCertificate({
      tenantId: ctx.tenant.id,
      customerOrgId: ctx.organization.id,
      documentUrl: String(formData.get("documentUrl") ?? ""),
      jurisdiction: String(formData.get("jurisdiction") ?? ""),
      certificateNumber: String(formData.get("certificateNumber") ?? ""),
      expirationDate: String(formData.get("expirationDate") ?? "") || undefined,
      userId: ctx.user.id,
    });
    revalidatePath("/portal/organization");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/portal/organization", error);
  }
}

export async function reorderAction(formData: FormData): Promise<void> {
  const ctx = await requireCustomer("orders:place");
  try {
    const skipped = await reorder(
      ctx.tenant.id,
      ctx.organization.id,
      ctx.user.id,
      String(formData.get("orderId") ?? ""),
    );
    revalidatePath("/portal/cart");
    redirect(
      skipped.length
        ? `/portal/cart?warning=${encodeURIComponent(`Unavailable, skipped: ${skipped.join(", ")}`)}`
        : "/portal/cart",
    );
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/portal/orders", error);
  }
}
