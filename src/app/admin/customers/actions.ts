"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireTenantStaff } from "@/server/context";
import {
  ApprovalConflictError,
  approveApplication,
  declineApplication,
  requestApplicationInfo,
} from "@/server/applications";
import { setOrganizationStatus } from "@/server/customers";
import { createInvitation } from "@/server/invitations";
import type { CustomerRoleType } from "@/generated/prisma/client";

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

export async function approveApplicationAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("customers:approve");
  const applicationId = String(formData.get("applicationId") ?? "");
  try {
    const { orgId } = await approveApplication(
      ctx.tenant.id,
      applicationId,
      ctx.user.id,
    );
    redirect(`/admin/customers/${orgId}?approved=1`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    // Optimistic-concurrency conflict surfaces who already decided (codex §9.2)
    if (error instanceof ApprovalConflictError) {
      errorRedirect(`/admin/applications/${applicationId}`, error);
    }
    errorRedirect(`/admin/applications/${applicationId}`, error);
  }
}

export async function declineApplicationAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("customers:approve");
  const applicationId = String(formData.get("applicationId") ?? "");
  try {
    await declineApplication(
      ctx.tenant.id,
      applicationId,
      String(formData.get("reason") ?? ""),
      ctx.user.id,
    );
    revalidatePath("/admin/applications");
    redirect("/admin/applications");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/applications/${applicationId}`, error);
  }
}

export async function requestInfoAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("customers:approve");
  const applicationId = String(formData.get("applicationId") ?? "");
  try {
    await requestApplicationInfo(
      ctx.tenant.id,
      applicationId,
      String(formData.get("message") ?? ""),
      ctx.user.id,
    );
    revalidatePath(`/admin/applications/${applicationId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/applications/${applicationId}`, error);
  }
}

export async function setCustomerStatusAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("customers:manage");
  const orgId = String(formData.get("orgId") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!["ACTIVE", "SUSPENDED", "DECLINED"].includes(status)) return;
  try {
    await setOrganizationStatus(
      ctx.tenant.id,
      orgId,
      status as "ACTIVE" | "SUSPENDED" | "DECLINED",
      ctx.user.id,
    );
    revalidatePath(`/admin/customers/${orgId}`);
    revalidatePath("/admin/customers");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/customers/${orgId}`, error);
  }
}

export async function inviteCustomerAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("customers:manage");
  try {
    const headerStore = await headers();
    const host = headerStore.get("host") ?? "localhost:3000";
    const protocol = process.env.NODE_ENV === "production" ? "https" : "http";
    await createInvitation({
      tenantId: ctx.tenant.id,
      email: String(formData.get("email") ?? ""),
      invitedById: ctx.user.id,
      newOrgName: String(formData.get("orgName") ?? ""),
      role: "OWNER_ADMIN",
      baseUrl: `${protocol}://${host}`,
    });
    revalidatePath("/admin/customers");
    redirect("/admin/customers?invited=1");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/admin/customers", error);
  }
}

export async function inviteUserToOrgAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("customers:manage");
  const orgId = String(formData.get("orgId") ?? "");
  try {
    const headerStore = await headers();
    const host = headerStore.get("host") ?? "localhost:3000";
    const protocol = process.env.NODE_ENV === "production" ? "https" : "http";
    await createInvitation({
      tenantId: ctx.tenant.id,
      email: String(formData.get("email") ?? ""),
      invitedById: ctx.user.id,
      customerOrgId: orgId,
      role: String(formData.get("role") ?? "PURCHASER") as CustomerRoleType,
      baseUrl: `${protocol}://${host}`,
    });
    revalidatePath(`/admin/customers/${orgId}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(`/admin/customers/${orgId}`, error);
  }
}
