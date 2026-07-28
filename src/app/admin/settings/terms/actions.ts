"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireTenantStaff } from "@/server/context";
import { publishTermsVersion } from "@/server/terms";

export async function publishTermsAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("settings:manage");
  try {
    await publishTermsVersion(
      ctx.tenant.id,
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
    redirect(`/admin/settings/terms?error=${encodeURIComponent(message)}`);
  }
  revalidatePath("/admin/settings/terms");
}
