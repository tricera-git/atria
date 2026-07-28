"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireTenantStaff } from "@/server/context";
import { updateEmailSender, verifyEmailDns } from "@/server/email-config";

function isRedirect(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    String((error as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")
  );
}

export async function updateSenderAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("settings:manage");
  try {
    await updateEmailSender(
      ctx.tenant.id,
      {
        senderName: String(formData.get("senderName") ?? ""),
        senderEmail: String(formData.get("senderEmail") ?? ""),
      },
      ctx.user.id,
    );
    revalidatePath("/admin/settings/email");
  } catch (error) {
    if (isRedirect(error)) throw error;
    const message =
      error instanceof Error ? error.message : "Something went wrong.";
    redirect(`/admin/settings/email?error=${encodeURIComponent(message)}`);
  }
}

export async function verifyDnsAction(): Promise<void> {
  const ctx = await requireTenantStaff("settings:manage");
  try {
    await verifyEmailDns(ctx.tenant.id);
    revalidatePath("/admin/settings/email");
  } catch (error) {
    if (isRedirect(error)) throw error;
    const message =
      error instanceof Error ? error.message : "Verification failed.";
    redirect(`/admin/settings/email?error=${encodeURIComponent(message)}`);
  }
}
