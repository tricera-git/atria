"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireTenantStaff } from "@/server/context";
import {
  createAccelerator,
  expireLoyaltyPoints,
  setAcceleratorActive,
  updateLoyaltyConfig,
} from "@/server/loyalty";

function isRedirect(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    String((error as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")
  );
}

function errorRedirect(error: unknown): never {
  const message =
    error instanceof Error ? error.message : "Something went wrong.";
  redirect(`/admin/loyalty?error=${encodeURIComponent(message)}`);
}

export async function updateLoyaltyConfigAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("loyalty:manage");
  try {
    await updateLoyaltyConfig(
      ctx.tenant.id,
      {
        enabled: formData.get("enabled") === "on",
        pointsPerDollar: String(formData.get("pointsPerDollar") ?? "1"),
        redemptionRate: String(formData.get("redemptionRate") ?? "0.01"),
      },
      ctx.user.id,
    );
    revalidatePath("/admin/loyalty");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(error);
  }
}

export async function createAcceleratorAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("loyalty:manage");
  try {
    await createAccelerator(
      ctx.tenant.id,
      {
        name: String(formData.get("name") ?? ""),
        multiplier: String(formData.get("multiplier") ?? "2"),
        skuId: String(formData.get("skuId") ?? "") || undefined,
        familyId: String(formData.get("familyId") ?? "") || undefined,
        startsAt: String(formData.get("startsAt") ?? "") || undefined,
        endsAt: String(formData.get("endsAt") ?? "") || undefined,
      },
      ctx.user.id,
    );
    revalidatePath("/admin/loyalty");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(error);
  }
}

export async function toggleAcceleratorAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("loyalty:manage");
  await setAcceleratorActive(
    ctx.tenant.id,
    String(formData.get("acceleratorId") ?? ""),
    formData.get("isActive") === "true",
    ctx.user.id,
  );
  revalidatePath("/admin/loyalty");
}

export async function runLoyaltyExpiryAction(): Promise<void> {
  const ctx = await requireTenantStaff("loyalty:manage");
  await expireLoyaltyPoints(ctx.tenant.id);
  revalidatePath("/admin/loyalty");
}
