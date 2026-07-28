"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireTenantStaff } from "@/server/context";
import {
  addDocument,
  addImage,
  addRestriction,
  createBundle,
  createFamily,
  createSku,
  removeImage,
  removeRestriction,
  setFamilyIngredients,
  setFamilySynonyms,
  setFamilyTags,
  updateFamily,
  updateSku,
  upsertLot,
} from "@/server/catalog";
import { setTierPrice } from "@/server/pricing-admin";
import { prisma } from "@/lib/prisma";
import type { StaffContext } from "@/server/context";
import type { LotStatus, ProductStatus } from "@/generated/prisma/client";

// Tier prices are edited on the item itself (paired tierId/tierPrice fields).
// Saving them requires the Price Control permission; the inputs only render
// for staff who hold it.
async function saveTierPricesFromForm(
  ctx: StaffContext,
  skuId: string,
  formData: FormData,
): Promise<void> {
  const tierIds = formData.getAll("tierId").map(String);
  if (tierIds.length === 0) return;
  if (!ctx.can("pricing:control")) {
    throw new Error("You do not have permission to change tier prices.");
  }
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
}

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

function splitList(value: FormDataEntryValue | null): string[] {
  return String(value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function createFamilyAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("catalog:manage");
  try {
    const { id } = await createFamily(
      ctx.tenant.id,
      {
        name: String(formData.get("name") ?? ""),
        description: String(formData.get("description") ?? ""),
      },
      ctx.user.id,
    );
    redirect(`/admin/catalog/${id}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/admin/catalog", error);
  }
}

export async function updateFamilyAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("catalog:manage");
  const familyId = String(formData.get("familyId") ?? "");
  try {
    await updateFamily(
      ctx.tenant.id,
      familyId,
      {
        name: String(formData.get("name") ?? ""),
        description: String(formData.get("description") ?? ""),
        status: String(formData.get("status") ?? "ACTIVE") as ProductStatus,
      },
      ctx.user.id,
    );
    await setFamilyTags(
      ctx.tenant.id,
      familyId,
      splitList(formData.get("tags")),
      ctx.user.id,
    );
    await setFamilySynonyms(
      ctx.tenant.id,
      familyId,
      splitList(formData.get("synonyms")),
      ctx.user.id,
    );
    await setFamilyIngredients(
      ctx.tenant.id,
      familyId,
      splitList(formData.get("ingredients")),
      ctx.user.id,
    );
    revalidatePath(`/admin/catalog/${familyId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/catalog/${familyId}`, error);
  }
}

export async function createSkuAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("catalog:manage");
  const familyId = String(formData.get("familyId") ?? "");
  try {
    const { id } = await createSku(
      ctx.tenant.id,
      {
        familyId,
        name: String(formData.get("name") ?? ""),
        skuCode: String(formData.get("skuCode") ?? ""),
        variantLabel: String(formData.get("variantLabel") ?? ""),
        strength: String(formData.get("strength") ?? ""),
        vialSize: String(formData.get("vialSize") ?? ""),
        basePrice: String(formData.get("basePrice") ?? "0"),
        minQuantity: Number(formData.get("minQuantity") ?? 1) || 1,
        quantityOnHand: Number(formData.get("quantityOnHand") ?? 0) || 0,
      },
      ctx.user.id,
    );
    await saveTierPricesFromForm(ctx, id, formData);
    revalidatePath(`/admin/catalog/${familyId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/catalog/${familyId}`, error);
  }
}

export async function updateSkuAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("catalog:manage");
  const skuId = String(formData.get("skuId") ?? "");
  try {
    await updateSku(
      ctx.tenant.id,
      skuId,
      {
        name: String(formData.get("name") ?? ""),
        variantLabel: String(formData.get("variantLabel") ?? ""),
        strength: String(formData.get("strength") ?? ""),
        vialSize: String(formData.get("vialSize") ?? ""),
        basePrice: String(formData.get("basePrice") ?? ""),
        status: String(formData.get("status") ?? "ACTIVE") as ProductStatus,
        minQuantity: Number(formData.get("minQuantity") ?? 1) || 1,
        quantityOnHand: Number(formData.get("quantityOnHand") ?? 0) || 0,
      },
      ctx.user.id,
    );
    await saveTierPricesFromForm(ctx, skuId, formData);
    revalidatePath(`/admin/catalog/sku/${skuId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/catalog/sku/${skuId}`, error);
  }
}

export async function createBundleAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("catalog:manage");
  try {
    const componentIds = formData.getAll("componentSkuId").map(String);
    const componentQtys = formData.getAll("componentQty").map(Number);
    const components = componentIds
      .map((skuId, index) => ({
        skuId,
        quantity: componentQtys[index] || 1,
      }))
      .filter((component) => component.skuId);
    await createBundle(
      ctx.tenant.id,
      {
        name: String(formData.get("name") ?? ""),
        skuCode: String(formData.get("skuCode") ?? ""),
        basePrice: String(formData.get("basePrice") ?? "0"),
        components,
      },
      ctx.user.id,
    );
    revalidatePath("/admin/catalog");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/admin/catalog", error);
  }
}

export async function addRestrictionAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("catalog:manage");
  const returnTo = String(formData.get("returnTo") ?? "/admin/catalog");
  try {
    await addRestriction(
      ctx.tenant.id,
      {
        customerOrgId: String(formData.get("customerOrgId") ?? ""),
        skuId: String(formData.get("skuId") ?? "") || undefined,
        familyId: String(formData.get("familyId") ?? "") || undefined,
        reason: String(formData.get("reason") ?? ""),
      },
      ctx.user.id,
    );
    revalidatePath(returnTo);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(returnTo, error);
  }
}

export async function removeRestrictionAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("catalog:manage");
  const returnTo = String(formData.get("returnTo") ?? "/admin/catalog");
  try {
    await removeRestriction(
      ctx.tenant.id,
      String(formData.get("restrictionId") ?? ""),
      ctx.user.id,
    );
    revalidatePath(returnTo);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(returnTo, error);
  }
}

export async function addDocumentAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("catalog:manage");
  const returnTo = String(formData.get("returnTo") ?? "/admin/catalog");
  try {
    await addDocument(
      ctx.tenant.id,
      {
        name: String(formData.get("name") ?? ""),
        url: String(formData.get("url") ?? ""),
        familyId: String(formData.get("familyId") ?? "") || undefined,
        skuId: String(formData.get("skuId") ?? "") || undefined,
        lotId: String(formData.get("lotId") ?? "") || undefined,
        isCoa: formData.get("isCoa") === "on",
      },
      ctx.user.id,
    );
    revalidatePath(returnTo);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(returnTo, error);
  }
}

export async function upsertLotAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("catalog:manage");
  const familyId = String(formData.get("familyId") ?? "");
  try {
    await upsertLot(
      ctx.tenant.id,
      {
        familyId,
        skuId: String(formData.get("skuId") ?? "") || undefined,
        lotNumber: String(formData.get("lotNumber") ?? ""),
        batchNumber: String(formData.get("batchNumber") ?? ""),
        quantity: Number(formData.get("quantity") ?? 0) || 0,
        manufacturedDate:
          String(formData.get("manufacturedDate") ?? "") || undefined,
        expirationDate:
          String(formData.get("expirationDate") ?? "") || undefined,
        status: String(formData.get("status") ?? "ACTIVE") as LotStatus,
        storageInstructions: String(formData.get("storageInstructions") ?? ""),
      },
      ctx.user.id,
    );
    revalidatePath(`/admin/catalog/${familyId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/catalog/${familyId}`, error);
  }
}

export async function addImageAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("catalog:manage");
  const returnTo = String(formData.get("returnTo") ?? "/admin/catalog");
  try {
    await addImage(
      ctx.tenant.id,
      {
        url: String(formData.get("url") ?? ""),
        altText: String(formData.get("altText") ?? ""),
        familyId: String(formData.get("familyId") ?? "") || undefined,
        skuId: String(formData.get("skuId") ?? "") || undefined,
        sortOrder: Number(formData.get("sortOrder") ?? 0) || 0,
      },
      ctx.user.id,
    );
    revalidatePath(returnTo);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(returnTo, error);
  }
}

export async function removeImageAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("catalog:manage");
  const returnTo = String(formData.get("returnTo") ?? "/admin/catalog");
  try {
    await removeImage(
      ctx.tenant.id,
      String(formData.get("imageId") ?? ""),
      ctx.user.id,
    );
    revalidatePath(returnTo);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(returnTo, error);
  }
}

export async function addComplementaryAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("catalog:manage");
  const familyId = String(formData.get("familyId") ?? "");
  try {
    const recommendedFamilyId = String(
      formData.get("recommendedFamilyId") ?? "",
    );
    if (!recommendedFamilyId || recommendedFamilyId === familyId) {
      throw new Error("Pick a different family to recommend.");
    }
    const [family, recommended] = await Promise.all([
      prisma.productFamily.findFirst({
        where: { id: familyId, tenantId: ctx.tenant.id },
      }),
      prisma.productFamily.findFirst({
        where: { id: recommendedFamilyId, tenantId: ctx.tenant.id },
      }),
    ]);
    if (!family || !recommended) throw new Error("Family not found.");
    await prisma.complementaryProduct.upsert({
      where: {
        familyId_recommendedFamilyId: { familyId, recommendedFamilyId },
      },
      update: {},
      create: { tenantId: ctx.tenant.id, familyId, recommendedFamilyId },
    });
    revalidatePath(`/admin/catalog/${familyId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/catalog/${familyId}`, error);
  }
}

export async function removeComplementaryAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("catalog:manage");
  const familyId = String(formData.get("familyId") ?? "");
  await prisma.complementaryProduct.deleteMany({
    where: {
      id: String(formData.get("linkId") ?? ""),
      tenantId: ctx.tenant.id,
    },
  });
  revalidatePath(`/admin/catalog/${familyId}`);
}
