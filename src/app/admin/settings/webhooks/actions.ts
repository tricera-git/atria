"use server";

import { revalidatePath } from "next/cache";
import { requireTenantStaff } from "@/server/context";
import {
  createWebhookEndpoint,
  replayDelivery,
  setWebhookEndpointActive,
  testEndpoint,
} from "@/server/webhooks";

export async function createEndpointAction(input: {
  url: string;
  events: string[];
}): Promise<
  { ok: true; secret: string } | { ok: false; error: string }
> {
  try {
    const ctx = await requireTenantStaff("webhooks:manage");
    const { secret } = await createWebhookEndpoint(
      ctx.tenant.id,
      input,
      ctx.user.id,
    );
    revalidatePath("/admin/settings/webhooks");
    return { ok: true, secret };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Could not create endpoint.",
    };
  }
}

export async function toggleEndpointAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("webhooks:manage");
  await setWebhookEndpointActive(
    ctx.tenant.id,
    String(formData.get("endpointId") ?? ""),
    formData.get("isActive") === "true",
    ctx.user.id,
  );
  revalidatePath("/admin/settings/webhooks");
}

export async function replayDeliveryAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("webhooks:manage");
  await replayDelivery(
    ctx.tenant.id,
    String(formData.get("deliveryId") ?? ""),
    ctx.user.id,
  );
  revalidatePath("/admin/settings/webhooks");
}

export async function testEndpointAction(input: {
  endpointId: string;
}): Promise<
  | { ok: true; responseCode: number | null; responseExcerpt: string }
  | { ok: false; error: string }
> {
  try {
    const ctx = await requireTenantStaff("webhooks:manage");
    const outcome = await testEndpoint(ctx.tenant.id, input.endpointId);
    if (!outcome.ok) {
      return {
        ok: false,
        error: `Test failed${outcome.responseCode ? ` (HTTP ${outcome.responseCode})` : ""}: ${outcome.responseExcerpt}`,
      };
    }
    return {
      ok: true,
      responseCode: outcome.responseCode,
      responseExcerpt: outcome.responseExcerpt,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Test failed.",
    };
  }
}
