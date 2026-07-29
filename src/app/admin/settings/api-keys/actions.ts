"use server";

import { revalidatePath } from "next/cache";
import { requireTenantStaff } from "@/server/context";
import { createApiKey, revokeApiKey, rotateApiKey } from "@/server/api-keys";

export async function createApiKeyAction(input: {
  name: string;
  scopes: string[];
}): Promise<{ ok: true; key: string } | { ok: false; error: string }> {
  try {
    const ctx = await requireTenantStaff("api_keys:manage");
    const { key } = await createApiKey(ctx.tenant.id, input, ctx.user.id);
    revalidatePath("/admin/settings/api-keys");
    return { ok: true, key };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not create key.",
    };
  }
}

export async function rotateApiKeyAction(input: {
  keyId: string;
}): Promise<{ ok: true; key: string } | { ok: false; error: string }> {
  try {
    const ctx = await requireTenantStaff("api_keys:manage");
    const { key } = await rotateApiKey(ctx.tenant.id, input.keyId, ctx.user.id);
    revalidatePath("/admin/settings/api-keys");
    return { ok: true, key };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not rotate key.",
    };
  }
}

export async function revokeApiKeyAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("api_keys:manage");
  await revokeApiKey(
    ctx.tenant.id,
    String(formData.get("keyId") ?? ""),
    ctx.user.id,
  );
  revalidatePath("/admin/settings/api-keys");
}
