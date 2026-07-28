"use server";

import { revalidatePath } from "next/cache";
import { requireTenantStaff } from "@/server/context";
import { importProducts, type ImportResult } from "@/server/catalog-import";

export async function importProductsAction(
  formData: FormData,
): Promise<ImportResult> {
  try {
    const ctx = await requireTenantStaff("catalog:manage");
    const file = formData.get("file");
    const pasted = String(formData.get("pasted") ?? "");
    const text =
      file instanceof File && file.size > 0 ? await file.text() : pasted;
    const result = await importProducts(ctx.tenant.id, text, ctx.user.id);
    if (result.ok) {
      revalidatePath("/admin/catalog");
    }
    return result;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Import failed.",
      created: 0,
      updated: 0,
      failed: 0,
      rows: [],
    };
  }
}
