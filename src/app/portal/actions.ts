"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  requireCustomer,
  requestMeta,
  setActiveOrganization,
} from "@/server/customer-context";
import { acceptTerms } from "@/server/terms";
import { addLocation, setMembershipRole } from "@/server/customers";
import { createInvitation } from "@/server/invitations";
import { respondToApplication } from "@/server/applications";
import { headers } from "next/headers";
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

export async function switchOrganizationAction(
  formData: FormData,
): Promise<void> {
  await requireCustomer();
  try {
    await setActiveOrganization(String(formData.get("orgId") ?? ""));
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/portal", error);
  }
  redirect("/portal");
}

export async function acceptTermsAction(): Promise<void> {
  const ctx = await requireCustomer();
  const meta = await requestMeta();
  await acceptTerms({
    tenantId: ctx.tenant.id,
    customerOrgId: ctx.organization.id,
    userId: ctx.user.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
  revalidatePath("/portal/terms");
  redirect("/portal/terms?accepted=1");
}

export async function addLocationAction(formData: FormData): Promise<void> {
  const ctx = await requireCustomer("locations:manage");
  try {
    await addLocation(
      ctx.tenant.id,
      ctx.organization.id,
      {
        name: String(formData.get("name") ?? ""),
        address1: String(formData.get("address1") ?? ""),
        city: String(formData.get("city") ?? ""),
        state: String(formData.get("state") ?? ""),
        postalCode: String(formData.get("postalCode") ?? ""),
        phone: String(formData.get("phone") ?? ""),
      },
      ctx.user.id,
    );
    revalidatePath("/portal/organization");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/portal/organization", error);
  }
}

export async function inviteUserAction(formData: FormData): Promise<void> {
  const ctx = await requireCustomer("users:manage");
  const role = String(formData.get("role") ?? "PURCHASER") as CustomerRoleType;
  try {
    const headerStore = await headers();
    const host = headerStore.get("host") ?? "localhost:3000";
    const protocol = process.env.NODE_ENV === "production" ? "https" : "http";
    await createInvitation({
      tenantId: ctx.tenant.id,
      email: String(formData.get("email") ?? ""),
      invitedById: ctx.user.id,
      customerOrgId: ctx.organization.id,
      role,
      baseUrl: `${protocol}://${host}`,
    });
    revalidatePath("/portal/organization");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/portal/organization", error);
  }
}

export async function setMemberRoleAction(formData: FormData): Promise<void> {
  const ctx = await requireCustomer("users:manage");
  try {
    await setMembershipRole(
      ctx.tenant.id,
      ctx.organization.id,
      String(formData.get("membershipId") ?? ""),
      String(formData.get("role") ?? "") as CustomerRoleType,
      ctx.user.id,
    );
    revalidatePath("/portal/organization");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/portal/organization", error);
  }
}

export async function respondToApplicationAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireCustomer();
  try {
    await respondToApplication(
      ctx.tenant.id,
      String(formData.get("applicationId") ?? ""),
      ctx.user.id,
      String(formData.get("message") ?? ""),
    );
    revalidatePath("/portal/application");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect("/portal/application", error);
  }
}

export async function redeemRewardAction(formData: FormData): Promise<void> {
  const ctx = await requireCustomer("loyalty:view");
  try {
    const { redeemReward } = await import("@/server/loyalty-rewards");
    const result = await redeemReward(
      ctx.tenant.id,
      ctx.organization.id,
      String(formData.get("rewardId") ?? ""),
      ctx.user.id,
    );
    redirect(`/portal?redeemed=${encodeURIComponent(result.name)}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    const message =
      error instanceof Error ? error.message : "Could not redeem reward.";
    redirect(`/portal?error=${encodeURIComponent(message)}`);
  }
}
