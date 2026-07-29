import Link from "next/link";
import { requireTenantStaff } from "@/server/context";
import { Card } from "@/components/ui";
import { ImportForm } from "./import-form";

export default async function CatalogImportPage() {
  await requireTenantStaff("catalog:manage");

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">Import products</h1>
        <p className="mt-1 text-sm text-slate-600">
          One row per SKU — family columns repeat on each row and are applied
          the first time a family appears. SKUs are matched by{" "}
          <code>sku_code</code>: existing SKUs are updated (blank cells leave
          the current value), new codes are created. Lists (tags, synonyms,
          ingredients, image URLs) use <code>;</code> between values. The
          template includes a <code>tier_price_…</code> column for every
          configured tier.
        </p>
        <p className="mt-2 text-sm">
          <a
            href="/admin/catalog/import/template"
            className="underline"
            download
          >
            Download the CSV template
          </a>
          <span className="mx-2 text-slate-300">·</span>
          <Link href="/admin/catalog" className="underline">
            Back to products
          </Link>
        </p>
      </div>

      <Card>
        <ImportForm />
      </Card>
    </div>
  );
}
