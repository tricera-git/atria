"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireTenantStaff } from "@/server/context";
import { publishPolicyVersion, POLICY_LABELS } from "@/server/terms";
import type { PolicyType } from "@/generated/prisma/client";

export async function publishPolicyAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("settings:manage");
  const type = String(formData.get("type") ?? "TERMS") as PolicyType;
  if (!(type in POLICY_LABELS)) redirect("/admin/settings/policies");
  try {
    await publishPolicyVersion(
      ctx.tenant.id,
      type,
      String(formData.get("content") ?? ""),
      ctx.user.id,
    );
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "digest" in error &&
      String((error as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")
    ) {
      throw error;
    }
    const message =
      error instanceof Error ? error.message : "Something went wrong.";
    redirect(
      `/admin/settings/policies?type=${type}&error=${encodeURIComponent(message)}`,
    );
  }
  revalidatePath("/admin/settings/policies");
  redirect(`/admin/settings/policies?type=${type}&published=1`);
}
