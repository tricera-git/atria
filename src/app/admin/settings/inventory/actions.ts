"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireTenantStaff } from "@/server/context";
import {
  runInventorySync,
  updateInventorySyncConfig,
} from "@/server/inventory-sync";
import type { InventorySyncMode } from "@/generated/prisma/client";

function isRedirect(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    String((error as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")
  );
}

export async function updateSyncConfigAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("settings:manage");
  try {
    await updateInventorySyncConfig(
      ctx.tenant.id,
      {
        mode: String(formData.get("mode") ?? "NATIVE") as InventorySyncMode,
        feedUrl: String(formData.get("feedUrl") ?? ""),
        intervalMinutes: Number(formData.get("intervalMinutes") ?? 30) || 30,
      },
      ctx.user.id,
    );
    revalidatePath("/admin/settings/inventory");
  } catch (error) {
    if (isRedirect(error)) throw error;
    const message =
      error instanceof Error ? error.message : "Something went wrong.";
    redirect(`/admin/settings/inventory?error=${encodeURIComponent(message)}`);
  }
}

export async function runSyncNowAction(): Promise<void> {
  const ctx = await requireTenantStaff("settings:manage");
  try {
    await runInventorySync(ctx.tenant.id, "manual", ctx.user.id);
    revalidatePath("/admin/settings/inventory");
  } catch (error) {
    if (isRedirect(error)) throw error;
    const message =
      error instanceof Error ? error.message : "Sync failed.";
    redirect(`/admin/settings/inventory?error=${encodeURIComponent(message)}`);
  }
}
