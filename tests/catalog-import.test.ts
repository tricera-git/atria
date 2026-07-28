// CSV product import: parsing, create-vs-update by sku_code, family
// find-or-create, list fields, tier price columns, per-row error isolation.
// Plus policy versioning (all four types share the terms model).
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createTenant } from "@/server/tenants";
import { parseCsv, parseCsvRecords, toCsv } from "@/lib/csv";
import { buildImportTemplate, importProducts } from "@/server/catalog-import";
import { createTier } from "@/server/pricing-admin";
import { activePolicyVersion, publishPolicyVersion } from "@/server/terms";

const RUN = `imp${Date.now()}`;
let tenantId: string;
let actorId: string;

beforeAll(async () => {
  const actor = await prisma.user.create({
    data: { email: `${RUN}-actor@test.local`, name: "Import Actor" },
  });
  actorId = actor.id;
  tenantId = (
    await createTenant({ name: "Import T", slug: `${RUN}-t`, actorUserId: actorId })
  ).id;
  await createTier(tenantId, { name: "Gold", rank: 10 }, actorId);
});

describe("csv parsing", () => {
  it("handles quoted cells, embedded commas/quotes, CRLF, blank lines", () => {
    const rows = parseCsv('a,"b,1","say ""hi"""\r\n\r\nc,,d\n');
    expect(rows).toEqual([
      ["a", "b,1", 'say "hi"'],
      ["c", "", "d"],
    ]);
  });

  it("round-trips through toCsv", () => {
    const original = [
      ["h1", "h 2"],
      ['with "quote"', "with,comma"],
    ];
    expect(parseCsv(toCsv(original))).toEqual(original);
  });

  it("normalizes headers into records with line numbers", () => {
    const { headers, records } = parseCsvRecords("SKU Code,Name\nA1,First\nA2,Second");
    expect(headers).toEqual(["sku_code", "name"]);
    expect(records[1]).toEqual({
      line: 3,
      values: { sku_code: "A2", name: "Second" },
    });
  });
});

describe("product import", () => {
  it("creates family, SKU, lists, and tier prices from a template-shaped row", async () => {
    const template = await buildImportTemplate(tenantId);
    expect(template).toContain("tier_price_gold");

    const csv = [
      "family_name,family_slug,tags,synonyms,sku_code,sku_name,variant_label,base_price,min_quantity,track_inventory,quantity_on_hand,tier_price_gold",
      `TB-500,${RUN}-tb500,peptide;recovery,thymosin beta;tb500,${RUN}-TB-5,TB-500 5mg,5mg,60.00,2,false,25,55.50`,
    ].join("\n");
    const result = await importProducts(tenantId, csv, actorId);
    expect(result.ok).toBe(true);
    expect(result.created).toBe(1);
    expect(result.failed).toBe(0);

    const sku = await prisma.productSKU.findUnique({
      where: {
        tenantId_skuCode: { tenantId, skuCode: `${RUN}-TB-5`.toUpperCase() },
      },
      include: { family: { include: { synonyms: true, tagAssignments: true } }, tierPrices: true },
    });
    expect(sku?.family?.slug).toBe(`${RUN}-tb500`);
    expect(sku?.minQuantity).toBe(2);
    expect(sku?.trackInventory).toBe(false);
    expect(sku?.quantityOnHand).toBe(25);
    expect(sku?.family?.synonyms).toHaveLength(2);
    expect(sku?.family?.tagAssignments).toHaveLength(2);
    expect(sku?.tierPrices).toHaveLength(1);
    expect(Number(sku?.tierPrices[0].price)).toBe(55.5);
  });

  it("updates an existing SKU by sku_code, leaving blank cells untouched", async () => {
    const csv = [
      "sku_code,base_price,quantity_on_hand",
      `${RUN}-TB-5,65.00,`,
    ].join("\n");
    const result = await importProducts(tenantId, csv, actorId);
    expect(result.updated).toBe(1);
    const sku = await prisma.productSKU.findUnique({
      where: {
        tenantId_skuCode: { tenantId, skuCode: `${RUN}-TB-5`.toUpperCase() },
      },
    });
    expect(Number(sku?.basePrice)).toBe(65);
    expect(sku?.quantityOnHand).toBe(25); // unchanged
  });

  it("isolates bad rows without aborting the rest", async () => {
    const csv = [
      "sku_code,sku_name,base_price,sku_status",
      `${RUN}-OK-1,Fine Product,10.00,ACTIVE`,
      `${RUN}-BAD-1,Broken Product,not-a-price,ACTIVE`,
      `${RUN}-BAD-2,Bad Status,10.00,NOT_A_STATUS`,
    ].join("\n");
    const result = await importProducts(tenantId, csv, actorId);
    expect(result.created).toBe(1);
    expect(result.failed).toBe(2);
    expect(result.rows.find((r) => r.skuCode.includes("BAD-1"))?.ok).toBe(false);
  });

  it("rejects unknown tier columns up front", async () => {
    const result = await importProducts(
      tenantId,
      "sku_code,tier_price_platinum\nX,12",
      actorId,
    );
    expect(result.ok).toBe(false);
    expect(result.error).toContain("tier_price_platinum");
  });
});

describe("policy versioning", () => {
  it("versions each policy type independently", async () => {
    await publishPolicyVersion(tenantId, "TERMS", "terms v1", actorId);
    await publishPolicyVersion(tenantId, "SHIPPING", "ships in 2 days", actorId);
    await publishPolicyVersion(tenantId, "SHIPPING", "ships same day", actorId);

    const terms = await activePolicyVersion(tenantId, "TERMS");
    const shipping = await activePolicyVersion(tenantId, "SHIPPING");
    const refund = await activePolicyVersion(tenantId, "REFUND");
    expect(terms?.version).toBe(1);
    expect(shipping?.version).toBe(2);
    expect(shipping?.content).toBe("ships same day");
    expect(refund).toBeNull();

    const shippingVersions = await prisma.termsVersion.findMany({
      where: { tenantId, type: "SHIPPING" },
    });
    expect(shippingVersions.filter((v) => v.isActive)).toHaveLength(1);
  });
});
