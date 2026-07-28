import { requireTenantStaff } from "@/server/context";
import { buildImportTemplate } from "@/server/catalog-import";

export async function GET() {
  const ctx = await requireTenantStaff("catalog:manage");
  const csv = await buildImportTemplate(ctx.tenant.id);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="product-import-template.csv"',
    },
  });
}
