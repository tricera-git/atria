"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireTenantStaff } from "@/server/context";
import {
  applyDueScheduledPriceChanges,
  assignCustomerTier,
  createPromotion,
  createQuantityRule,
  createTier,
  schedulePriceChange,
  setNegotiatedPrice,
  setPromotionActive,
  setQuantityRuleActive,
  setTierPrice,
} from "@/server/pricing-admin";
import type {
  AdjustKind,
  DiscountType,
  PromoBenefit,
  QuantityScope,
  SpendBasis,
  TierMode,
} from "@/generated/prisma/client";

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

export async function createTierAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("pricing:control");
  try {
    await createTier(
      ctx.tenant.id,
      {
        name: String(formData.get("name") ?? ""),
        rank: Number(formData.get("rank") ?? 0) || 0,
        minSpend: String(formData.get("minSpend") ?? "") || undefined,
        spendBasis: String(formData.get("spendBasis") ?? "LIFETIME") as SpendBasis,
        trailingMonths: Number(formData.get("trailingMonths") ?? 12) || 12,
      },
      ctx.user.id,
    );
    revalidatePath("/admin/pricing");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/admin/pricing", error);
  }
}

// One form per SKU row saves that SKU's price across every tier.
export async function saveTierPricesAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("pricing:control");
  const skuId = String(formData.get("skuId") ?? "");
  try {
    const tierIds = formData.getAll("tierId").map(String);
    const prices = formData.getAll("tierPrice").map(String);
    for (let index = 0; index < tierIds.length; index += 1) {
      await setTierPrice(
        ctx.tenant.id,
        tierIds[index],
        skuId,
        prices[index] || null,
        ctx.user.id,
      );
    }
    revalidatePath("/admin/pricing");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/admin/pricing", error);
  }
}

export async function setNegotiatedPriceAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("pricing:control");
  try {
    await setNegotiatedPrice(
      ctx.tenant.id,
      String(formData.get("customerOrgId") ?? ""),
      String(formData.get("skuId") ?? ""),
      String(formData.get("price") ?? "") || null,
      String(formData.get("note") ?? ""),
      ctx.user.id,
    );
    revalidatePath("/admin/pricing");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/admin/pricing", error);
  }
}

export async function assignTierAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("pricing:control");
  const orgId = String(formData.get("customerOrgId") ?? "");
  try {
    await assignCustomerTier(
      ctx.tenant.id,
      orgId,
      {
        tierId: String(formData.get("tierId") ?? "") || null,
        tierMode: String(formData.get("tierMode") ?? "AUTOMATIC") as TierMode,
      },
      ctx.user.id,
    );
    revalidatePath(`/admin/customers/${orgId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/customers/${orgId}`, error);
  }
}

export async function createQuantityRuleAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("pricing:control");
  try {
    await createQuantityRule(
      ctx.tenant.id,
      {
        name: String(formData.get("name") ?? ""),
        scope: String(formData.get("scope") ?? "SAME_SKU") as QuantityScope,
        threshold: Number(formData.get("threshold") ?? 0) || 0,
        discountType: String(
          formData.get("discountType") ?? "PERCENT",
        ) as DiscountType,
        discountValue: String(formData.get("discountValue") ?? "0"),
        skuIds: formData.getAll("skuIds").map(String).filter(Boolean),
        familyIds: formData.getAll("familyIds").map(String).filter(Boolean),
        eligibleTierIds: formData
          .getAll("eligibleTierIds")
          .map(String)
          .filter(Boolean),
        excludedOrgIds: formData
          .getAll("excludedOrgIds")
          .map(String)
          .filter(Boolean),
        stackable: formData.get("stackable") === "on",
        startsAt: String(formData.get("startsAt") ?? "") || undefined,
        endsAt: String(formData.get("endsAt") ?? "") || undefined,
      },
      ctx.user.id,
    );
    revalidatePath("/admin/pricing/rules");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/admin/pricing/rules", error);
  }
}

export async function toggleQuantityRuleAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("pricing:control");
  await setQuantityRuleActive(
    ctx.tenant.id,
    String(formData.get("ruleId") ?? ""),
    formData.get("isActive") === "true",
    ctx.user.id,
  );
  revalidatePath("/admin/pricing/rules");
}

export async function createPromotionAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("pricing:control");
  try {
    await createPromotion(
      ctx.tenant.id,
      {
        name: String(formData.get("name") ?? ""),
        benefit: String(formData.get("benefit") ?? "PERCENT") as PromoBenefit,
        value: String(formData.get("value") ?? "") || undefined,
        minQuantity: Number(formData.get("minQuantity") ?? 0) || undefined,
        minSubtotal: String(formData.get("minSubtotal") ?? "") || undefined,
        stackable: formData.get("stackable") === "on",
        skuIds: formData.getAll("skuIds").map(String).filter(Boolean),
        familyIds: formData.getAll("familyIds").map(String).filter(Boolean),
        eligibleTierIds: formData
          .getAll("eligibleTierIds")
          .map(String)
          .filter(Boolean),
        excludedTierIds: formData
          .getAll("excludedTierIds")
          .map(String)
          .filter(Boolean),
        eligibleOrgIds: formData
          .getAll("eligibleOrgIds")
          .map(String)
          .filter(Boolean),
        excludedOrgIds: formData
          .getAll("excludedOrgIds")
          .map(String)
          .filter(Boolean),
        startsAt: String(formData.get("startsAt") ?? "") || undefined,
        endsAt: String(formData.get("endsAt") ?? "") || undefined,
      },
      ctx.user.id,
    );
    revalidatePath("/admin/pricing/promotions");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/admin/pricing/promotions", error);
  }
}

export async function togglePromotionAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("pricing:control");
  await setPromotionActive(
    ctx.tenant.id,
    String(formData.get("promotionId") ?? ""),
    formData.get("isActive") === "true",
    ctx.user.id,
  );
  revalidatePath("/admin/pricing/promotions");
}

export async function schedulePriceChangeAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("pricing:control");
  try {
    await schedulePriceChange(
      ctx.tenant.id,
      {
        scope: String(formData.get("scope") ?? "STANDARD_SKU") as
          | "STANDARD_SKU"
          | "TIER_BULK",
        skuId: String(formData.get("skuId") ?? "") || undefined,
        tierId: String(formData.get("tierId") ?? "") || undefined,
        adjust: String(formData.get("adjust") ?? "SET") as AdjustKind,
        value: String(formData.get("value") ?? "0"),
        effectiveAt: String(formData.get("effectiveAt") ?? ""),
        note: String(formData.get("note") ?? ""),
      },
      ctx.user.id,
    );
    revalidatePath("/admin/pricing/scheduled");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/admin/pricing/scheduled", error);
  }
}

export async function applyDueChangesAction(): Promise<void> {
  const ctx = await requireTenantStaff("pricing:control");
  await applyDueScheduledPriceChanges(ctx.tenant.id, ctx.user.id);
  revalidatePath("/admin/pricing/scheduled");
  revalidatePath("/admin/pricing");
}
