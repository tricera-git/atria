"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { audit } from "@/server/audit";
import {
  addStaffMember,
  createRole,
  setStaffRole,
  setStaffStatus,
  updateRolePermissions,
} from "@/server/staff";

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

export async function addStaffAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("staff:manage");
  try {
    await addStaffMember({
      tenantId: ctx.tenant.id,
      email: String(formData.get("email") ?? ""),
      name: String(formData.get("name") ?? ""),
      password: String(formData.get("password") ?? "") || undefined,
      roleId: String(formData.get("roleId") ?? ""),
      actorUserId: ctx.user.id,
    });
    revalidatePath("/admin/staff");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/admin/staff", error);
  }
}

export async function setStaffRoleAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("staff:manage");
  try {
    await setStaffRole(
      ctx.tenant.id,
      String(formData.get("membershipId") ?? ""),
      String(formData.get("roleId") ?? ""),
      ctx.user.id,
    );
    revalidatePath("/admin/staff");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/admin/staff", error);
  }
}

export async function setStaffStatusAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("staff:manage");
  const status = String(formData.get("status") ?? "");
  if (status !== "ACTIVE" && status !== "SUSPENDED") return;
  try {
    await setStaffStatus(
      ctx.tenant.id,
      String(formData.get("membershipId") ?? ""),
      status,
      ctx.user.id,
    );
    revalidatePath("/admin/staff");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/admin/staff", error);
  }
}

export async function createRoleAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("staff:manage");
  try {
    await createRole(
      ctx.tenant.id,
      String(formData.get("name") ?? ""),
      formData.getAll("permissions").map(String),
      ctx.user.id,
    );
    revalidatePath("/admin/roles");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/admin/roles", error);
  }
}

export async function updateRolePermissionsAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("staff:manage");
  const roleId = String(formData.get("roleId") ?? "");
  try {
    await updateRolePermissions(
      ctx.tenant.id,
      roleId,
      formData.getAll("permissions").map(String),
      ctx.user.id,
    );
    redirect("/admin/roles?saved=1");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/roles/${roleId}`, error);
  }
}

export async function updateBrandingAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("settings:manage");
  const fields = {
    storefrontName: String(formData.get("storefrontName") ?? "").trim() || null,
    supportEmail: String(formData.get("supportEmail") ?? "").trim() || null,
    primaryColor: String(formData.get("primaryColor") ?? "").trim() || null,
    accentColor: String(formData.get("accentColor") ?? "").trim() || null,
    legalFooter: String(formData.get("legalFooter") ?? "").trim() || null,
  };
  const previous = await prisma.tenantBranding.findUnique({
    where: { tenantId: ctx.tenant.id },
  });
  await prisma.$transaction(async (tx) => {
    await tx.tenantBranding.upsert({
      where: { tenantId: ctx.tenant.id },
      create: { tenantId: ctx.tenant.id, ...fields },
      update: fields,
    });
    await audit(
      {
        tenantId: ctx.tenant.id,
        actorUserId: ctx.user.id,
        action: "settings.branding_updated",
        entityType: "TenantBranding",
        entityId: ctx.tenant.id,
        oldValue: previous
          ? {
              storefrontName: previous.storefrontName,
              supportEmail: previous.supportEmail,
              primaryColor: previous.primaryColor,
              accentColor: previous.accentColor,
              legalFooter: previous.legalFooter,
            }
          : undefined,
        newValue: fields,
      },
      tx,
    );
  });
  revalidatePath("/admin/settings");
}
