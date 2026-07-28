import { NextRequest, NextResponse } from "next/server";
import { getCustomerContext } from "@/server/customer-context";
import { searchCatalog } from "@/server/search";

// Typeahead search for the customer storefront. Auth + active-organization
// scope are re-validated here — results never leak across tenants or to
// restricted customers (codex §19).
export async function GET(request: NextRequest) {
  const ctx = await getCustomerContext();
  if (!ctx) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const query = request.nextUrl.searchParams.get("q") ?? "";
  const results = await searchCatalog({
    tenantId: ctx.tenant.id,
    customerOrgId: ctx.organization.id,
    query,
    limit: 10,
  });
  return NextResponse.json({
    results: results.map((result) => ({
      skuId: result.skuId,
      name: result.name,
      variantLabel: result.variantLabel,
      familyName: result.familyName,
      familySlug: result.familySlug,
      basePrice: result.basePrice,
      status: result.status,
      isBundle: result.isBundle,
    })),
  });
}
