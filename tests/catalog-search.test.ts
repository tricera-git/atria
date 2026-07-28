// Phase C tests: weighted typo-tolerant search (normalization, synonyms,
// weighting, restrictions, tenant scoping) and bundle integrity.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createTenant } from "@/server/tenants";
import {
  createBundle,
  createFamily,
  createSku,
  setFamilySynonyms,
  setFamilyTags,
  addRestriction,
} from "@/server/catalog";
import { searchCatalog } from "@/server/search";

const RUN = `pc${Date.now()}`;
let tenantAId: string;
let tenantBId: string;
let actorId: string;
let orgAId: string;
let orgDeniedId: string;
let bpcFamilyId: string;
let bpc10Id: string;
let bpc20Id: string;
let tb10Id: string;

beforeAll(async () => {
  const actor = await prisma.user.create({
    data: { email: `${RUN}-actor@test.local`, name: "Catalog Actor" },
  });
  actorId = actor.id;
  tenantAId = (
    await createTenant({ name: "PC A", slug: `${RUN}-a`, actorUserId: actorId })
  ).id;
  tenantBId = (
    await createTenant({ name: "PC B", slug: `${RUN}-b`, actorUserId: actorId })
  ).id;

  const orgA = await prisma.customerOrganization.create({
    data: { tenantId: tenantAId, legalName: "Search Org", status: "ACTIVE" },
  });
  orgAId = orgA.id;
  const orgDenied = await prisma.customerOrganization.create({
    data: { tenantId: tenantAId, legalName: "Denied Org", status: "ACTIVE" },
  });
  orgDeniedId = orgDenied.id;

  const bpc = await createFamily(
    tenantAId,
    { name: "BPC-157", description: "Body protection compound peptide" },
    actorId,
  );
  bpcFamilyId = bpc.id;
  await setFamilyTags(tenantAId, bpc.id, ["BPC157"], actorId);
  await setFamilySynonyms(
    tenantAId,
    bpc.id,
    ["BPC157", "Body Protection Compound"],
    actorId,
  );
  bpc10Id = (
    await createSku(
      tenantAId,
      {
        familyId: bpc.id,
        name: "BPC-157 10mg",
        skuCode: `${RUN}-BPC10`,
        basePrice: "80.00",
        quantityOnHand: 10,
      },
      actorId,
    )
  ).id;
  bpc20Id = (
    await createSku(
      tenantAId,
      {
        familyId: bpc.id,
        name: "BPC-157 20mg",
        skuCode: `${RUN}-BPC20`,
        basePrice: "140.00",
        quantityOnHand: 10,
      },
      actorId,
    )
  ).id;

  const tb = await createFamily(tenantAId, { name: "TB-500" }, actorId);
  await setFamilySynonyms(
    tenantAId,
    tb.id,
    ["TB500", "Thymosin Beta-4"],
    actorId,
  );
  tb10Id = (
    await createSku(
      tenantAId,
      {
        familyId: tb.id,
        name: "TB-500 10mg",
        skuCode: `${RUN}-TB10`,
        basePrice: "110.00",
        quantityOnHand: 10,
      },
      actorId,
    )
  ).id;

  // Restriction: Denied Org cannot see BPC-157 20mg
  await addRestriction(
    tenantAId,
    { customerOrgId: orgDeniedId, skuId: bpc20Id },
    actorId,
  );
});

afterAll(async () => {
  await prisma.tenant.deleteMany({
    where: { id: { in: [tenantAId, tenantBId] } },
  });
  await prisma.user.deleteMany({ where: { email: { contains: RUN } } });
  await prisma.$disconnect();
});

function search(query: string, orgId: string = orgAId, tenantId: string = tenantAId) {
  return searchCatalog({ tenantId, customerOrgId: orgId, query });
}

describe("weighted search", () => {
  it("normalizes hyphens, spaces, and case (BPC157 ≡ BPC-157 ≡ bpc 157)", async () => {
    for (const query of ["BPC157", "BPC-157", "bpc 157"]) {
      const results = await search(query);
      expect(
        results.some((result) => result.name === "BPC-157 10mg"),
        `query "${query}" should find BPC-157`,
      ).toBe(true);
    }
  });

  it("matches synonyms (thymosin → TB-500)", async () => {
    const results = await search("thymosin");
    expect(results.some((result) => result.name === "TB-500 10mg")).toBe(true);
  });

  it("tolerates typos", async () => {
    const results = await search("BPC-1557");
    expect(results.some((result) => result.name.startsWith("BPC-157"))).toBe(
      true,
    );
  });

  it("ranks exact name matches highest; equal relevance sorts by price desc", async () => {
    const results = await search("BPC-157");
    expect(results.length).toBeGreaterThanOrEqual(2);
    // Both variants share the family-name match, so price desc applies
    expect(results[0].name).toBe("BPC-157 20mg");
    expect(Number(results[0].score)).toBeGreaterThanOrEqual(
      Number(results[results.length - 1].score),
    );
  });

  it("finds by exact SKU code", async () => {
    const results = await search(`${RUN}-TB10`);
    expect(results.some((result) => result.skuId === tb10Id)).toBe(true);
  });

  it("hides restricted SKUs from the denied organization only", async () => {
    const deniedResults = await search("BPC-157", orgDeniedId);
    expect(deniedResults.some((result) => result.skuId === bpc20Id)).toBe(false);
    expect(deniedResults.some((result) => result.skuId === bpc10Id)).toBe(true);
    const normalResults = await search("BPC-157", orgAId);
    expect(normalResults.some((result) => result.skuId === bpc20Id)).toBe(true);
  });

  it("never crosses tenants", async () => {
    const orgB = await prisma.customerOrganization.create({
      data: { tenantId: tenantBId, legalName: "B Org", status: "ACTIVE" },
    });
    const results = await search("BPC-157", orgB.id, tenantBId);
    expect(results).toHaveLength(0);
  });

  it("excludes HIDDEN skus", async () => {
    await prisma.productSKU.update({
      where: { id: tb10Id },
      data: { status: "HIDDEN" },
    });
    const results = await search("TB-500");
    expect(results.some((result) => result.skuId === tb10Id)).toBe(false);
    await prisma.productSKU.update({
      where: { id: tb10Id },
      data: { status: "ACTIVE" },
    });
  });
});

describe("bundles", () => {
  it("stores deterministic components and rejects unknown/cross-tenant SKUs", async () => {
    const bundle = await createBundle(
      tenantAId,
      {
        name: "Test Stack",
        skuCode: `${RUN}-STACK`,
        basePrice: "150.00",
        components: [
          { skuId: bpc10Id, quantity: 1 },
          { skuId: tb10Id, quantity: 2 },
        ],
      },
      actorId,
    );
    const components = await prisma.bundleComponent.findMany({
      where: { bundleSkuId: bundle.id },
    });
    expect(components).toHaveLength(2);
    expect(
      components.find((component) => component.componentSkuId === tb10Id)
        ?.quantity,
    ).toBe(2);

    await expect(
      createBundle(
        tenantBId,
        {
          name: "Cross Stack",
          skuCode: `${RUN}-XSTACK`,
          basePrice: "1.00",
          components: [{ skuId: bpc10Id, quantity: 1 }],
        },
        actorId,
      ),
    ).rejects.toThrow(/Component SKU not found/);
  });

  it("family restriction hides all family SKUs for that org", async () => {
    await addRestriction(
      tenantAId,
      { customerOrgId: orgDeniedId, familyId: bpcFamilyId },
      actorId,
    );
    const results = await search("BPC-157", orgDeniedId);
    expect(results).toHaveLength(0);
  });
});
