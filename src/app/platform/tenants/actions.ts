"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/server/context";
import {
  addTenantDomain,
  createTenant,
  setTenantStatus,
} from "@/server/tenants";
import { addStaffMember } from "@/server/staff";
import { prisma } from "@/lib/prisma";

function errorRedirect(path: string, error: unknown): never {
  const message =
    error instanceof Error ? error.message : "Something went wrong.";
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}

export async function createTenantAction(formData: FormData): Promise<void> {
  const { user } = await requirePlatformAdmin();
  try {
    const tenant = await createTenant({
      name: String(formData.get("name") ?? ""),
      slug: String(formData.get("slug") ?? ""),
      actorUserId: user.id,
    });
    redirect(`/platform/tenants/${tenant.id}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/platform/tenants", error);
  }
}

export async function setTenantStatusAction(formData: FormData): Promise<void> {
  const { user } = await requirePlatformAdmin();
  const tenantId = String(formData.get("tenantId") ?? "");
  const status = String(formData.get("status") ?? "");
  if (status !== "ACTIVE" && status !== "SUSPENDED") return;
  await setTenantStatus(tenantId, status, user.id);
  revalidatePath("/platform/tenants");
}

export async function addDomainAction(formData: FormData): Promise<void> {
  const { user } = await requirePlatformAdmin();
  const tenantId = String(formData.get("tenantId") ?? "");
  try {
    await addTenantDomain(tenantId, String(formData.get("domain") ?? ""), user.id);
    revalidatePath(`/platform/tenants/${tenantId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/platform/tenants/${tenantId}`, error);
  }
}

// Bootstrap path: platform admin creates the first staff member (typically the
// tenant Super Admin). Day-to-day staff management lives in the tenant admin.
export async function bootstrapStaffAction(formData: FormData): Promise<void> {
  const { user } = await requirePlatformAdmin();
  const tenantId = String(formData.get("tenantId") ?? "");
  try {
    const superAdminRole = await prisma.staffRole.findFirst({
      where: { tenantId, name: "Super Admin" },
    });
    if (!superAdminRole) throw new Error("Tenant has no Super Admin role.");
    await addStaffMember({
      tenantId,
      email: String(formData.get("email") ?? ""),
      name: String(formData.get("name") ?? ""),
      password: String(formData.get("password") ?? "") || undefined,
      roleId: superAdminRole.id,
      actorUserId: user.id,
    });
    revalidatePath(`/platform/tenants/${tenantId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/platform/tenants/${tenantId}`, error);
  }
}

// Next.js signals redirect() by throwing; don't swallow it in catch blocks.
function isRedirect(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    String((error as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")
  );
}
