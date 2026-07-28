"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireTenantStaff } from "@/server/context";
import {
  saveFieldLayout,
  setFieldActive,
  upsertFieldDefinition,
} from "@/server/applications";
import type { ApplicationFieldType } from "@/generated/prisma/client";

function isRedirect(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    String((error as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")
  );
}

export async function saveFieldAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("settings:manage");
  try {
    const options = String(formData.get("options") ?? "")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const visibleIfValues = String(formData.get("visibleIfValues") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    await upsertFieldDefinition(
      ctx.tenant.id,
      {
        key: String(formData.get("key") ?? "").trim(),
        label: String(formData.get("label") ?? ""),
        type: String(formData.get("type") ?? "SHORT_TEXT") as ApplicationFieldType,
        required: formData.get("required") === "on",
        options,
        visibleIfField:
          String(formData.get("visibleIfField") ?? "").trim() || undefined,
        visibleIfValues,
        helpText: String(formData.get("helpText") ?? ""),
        sortOrder: Number(formData.get("sortOrder") ?? 0) || 0,
      },
      ctx.user.id,
    );
    revalidatePath("/admin/settings/onboarding");
  } catch (error) {
    if (isRedirect(error)) throw error;
    const message =
      error instanceof Error ? error.message : "Something went wrong.";
    redirect(
      `/admin/settings/onboarding?error=${encodeURIComponent(message)}`,
    );
  }
}

// Called by the visual form builder after a drag or resize. Returns a result
// object (instead of redirecting) so the client can show save state inline.
export async function saveLayoutAction(
  layout: { key: string; sortOrder: number; span: number }[],
): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await requireTenantStaff("settings:manage");
    await saveFieldLayout(ctx.tenant.id, layout, ctx.user.id);
    revalidatePath("/admin/settings/onboarding");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Save failed.",
    };
  }
}

export async function toggleFieldAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("settings:manage");
  await setFieldActive(
    ctx.tenant.id,
    String(formData.get("key") ?? ""),
    formData.get("isActive") === "true",
    ctx.user.id,
  );
  revalidatePath("/admin/settings/onboarding");
}
