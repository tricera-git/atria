"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/server/context";
import {
  addTenantDomain,
  createTenant,
  setTenantStatus,
} from "@/server/tenants";
import { addStaffMember } from "@/server/staff";
import { mintLoginToken } from "@/server/auth/login";
import { tenantBaseUrl } from "@/server/tenant-links";
import { audit } from "@/server/audit";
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

// Explicit, audited login-as (codex §4.1): the platform admin gets a
// single-use, short-lived sign-in token for the target staff user and is
// handed off to the tenant's own host. The resulting session belongs to the
// target user, so their existing session is terminated and they are notified
// (one-session-per-user). Both the handoff and the login are audited.
export async function loginAsStaffAction(formData: FormData): Promise<void> {
  const { user: actor } = await requirePlatformAdmin();
  const membershipId = String(formData.get("membershipId") ?? "");
  const membership = await prisma.tenantStaffMembership.findUnique({
    where: { id: membershipId },
    include: { user: true, tenant: { include: { domains: true } } },
  });
  if (!membership || membership.status !== "ACTIVE") {
    errorRedirect(`/platform/tenants`, new Error("Staff member not found."));
  }
  await audit({
    tenantId: membership.tenantId,
    actorUserId: actor.id,
    action: "platform.login_as_staff",
    entityType: "User",
    entityId: membership.userId,
    metadata: { email: membership.user.email, tenant: membership.tenant.slug },
  });
  const token = await mintLoginToken(membership.userId, 2 * 60 * 1000);
  const headerStore = await headers();
  const base = tenantBaseUrl(
    membership.tenant,
    headerStore.get("host") ?? "localhost:3000",
  );
  redirect(`${base}/auth/magic?token=${token}`);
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
