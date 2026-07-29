"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireTenantStaff } from "@/server/context";
import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import {
  processPayoutBatch,
  setAgentCommissionRate,
  setCommissionStatus,
} from "@/server/commissions";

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
  redirect(`/admin/sales/commissions?error=${encodeURIComponent(message)}`);
}

export async function processPayoutsAction(): Promise<void> {
  const ctx = await requireTenantStaff("reports:view");
  try {
    const result = await processPayoutBatch(ctx.tenant.id, ctx.user.id);
    revalidatePath("/admin/sales/commissions");
    redirect(
      `/admin/sales/commissions?paid=${result.count}&total=${result.total}`,
    );
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(error);
  }
}

export async function setEntryStatusAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("reports:view");
  try {
    await setCommissionStatus(
      ctx.tenant.id,
      String(formData.get("entryId") ?? ""),
      String(formData.get("status") ?? "READY") as
        | "READY"
        | "ON_HOLD"
        | "PENDING_REVIEW",
      ctx.user.id,
    );
    revalidatePath("/admin/sales/commissions");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(error);
  }
}

export async function setAgentRateAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("reports:view");
  try {
    await setAgentCommissionRate(
      ctx.tenant.id,
      String(formData.get("agentUserId") ?? ""),
      String(formData.get("ratePct") ?? "").trim() || null,
      ctx.user.id,
    );
    revalidatePath("/admin/sales/commissions");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(error);
  }
}

export async function setDefaultRateAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("reports:view");
  try {
    const rate = Number(formData.get("ratePct") ?? 5);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      throw new Error("Rate must be between 0 and 100.");
    }
    await prisma.tenant.update({
      where: { id: ctx.tenant.id },
      data: { defaultCommissionRatePct: rate.toFixed(2) },
    });
    await audit({
      tenantId: ctx.tenant.id,
      actorUserId: ctx.user.id,
      action: "commission.default_rate_set",
      entityType: "Tenant",
      entityId: ctx.tenant.id,
      newValue: { ratePct: rate.toFixed(2) },
    });
    revalidatePath("/admin/sales/commissions");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(error);
  }
}

export async function setAgentQuotaAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("reports:view");
  try {
    const membership = await prisma.tenantStaffMembership.findFirst({
      where: {
        tenantId: ctx.tenant.id,
        userId: String(formData.get("agentUserId") ?? ""),
      },
    });
    if (!membership) throw new Error("Staff member not found.");
    const raw = String(formData.get("quota") ?? "").trim();
    const quota = raw === "" ? null : Number(raw);
    if (quota !== null && (!Number.isFinite(quota) || quota < 0)) {
      throw new Error("Quota must be a non-negative number.");
    }
    await prisma.tenantStaffMembership.update({
      where: { id: membership.id },
      data: { monthlyQuota: quota === null ? null : quota.toFixed(2) },
    });
    await audit({
      tenantId: ctx.tenant.id,
      actorUserId: ctx.user.id,
      action: "commission.quota_set",
      entityType: "TenantStaffMembership",
      entityId: membership.id,
      newValue: { monthlyQuota: quota },
    });
    revalidatePath("/admin/sales/commissions");
  } catch (error) {
    if (isRedirect(error)) throw error;
    errorRedirect(error);
  }
}
