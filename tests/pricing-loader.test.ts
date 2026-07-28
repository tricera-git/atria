// DB-backed tests for loadPricingContext eligibility filtering (§20.2/20.3):
// tier eligibility, customer exclusions, and date windows.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createTenant } from "@/server/tenants";
import { createFamily, createSku } from "@/server/catalog";
import { priceForCustomer } from "@/server/pricing";

const RUN = `pd${Date.now()}`;
let tenantId: string;
let actorId: string;
let goldOrgId: string;
let silverOrgId: string;
let excludedOrgId: string;
let skuId: string;

beforeAll(async () => {
  const actor = await prisma.user.create({
    data: { email: `${RUN}-actor@test.local`, name: "Pricing Actor" },
  });
  actorId = actor.id;
  tenantId = (
    await createTenant({ name: "PD", slug: `${RUN}-t`, actorUserId: actorId })
  ).id;

  const gold = await prisma.tier.create({
    data: { tenantId, name: "Gold", rank: 2 },
  });
  const silver = await prisma.tier.create({
    data: { tenantId, name: "Silver", rank: 1 },
  });

  goldOrgId = (
    await prisma.customerOrganization.create({
      data: {
        tenantId,
        legalName: "Gold Org",
        status: "ACTIVE",
        tierId: gold.id,
      },
    })
  ).id;
  silverOrgId = (
    await prisma.customerOrganization.create({
      data: {
        tenantId,
        legalName: "Silver Org",
        status: "ACTIVE",
        tierId: silver.id,
      },
    })
  ).id;
  excludedOrgId = (
    await prisma.customerOrganization.create({
      data: {
        tenantId,
        legalName: "Excluded Org",
        status: "ACTIVE",
        tierId: gold.id,
      },
    })
  ).id;

  const family = await createFamily(tenantId, { name: "Peptide" }, actorId);
  skuId = (
    await createSku(
      tenantId,
      {
        familyId: family.id,
        name: "Peptide 10mg",
        skuCode: `${RUN}-P10`,
        basePrice: "100.00",
      },
      actorId,
    )
  ).id;

  // Gold tier price
  await prisma.tierPrice.create({
    data: { tenantId, tierId: gold.id, skuId, price: "80.00" },
  });

  // Promotion: gold-only, excludes Excluded Org
  await prisma.promotion.create({
    data: {
      tenantId,
      name: "Gold promo",
      benefit: "PERCENT",
      value: "10.00",
      stackable: true,
      eligibleTierIds: [gold.id],
      excludedOrgIds: [excludedOrgId],
      skus: { create: [{ skuId }] },
    },
  });

  // Expired promotion — must never apply
  await prisma.promotion.create({
    data: {
      tenantId,
      name: "Expired promo",
      benefit: "PERCENT",
      value: "50.00",
      stackable: true,
      endsAt: new Date("2020-01-01"),
      skus: { create: [{ skuId }] },
    },
  });
});

afterAll(async () => {
  await prisma.tenant.delete({ where: { id: tenantId } });
  await prisma.user.deleteMany({ where: { email: { contains: RUN } } });
  await prisma.$disconnect();
});

describe("pricing context eligibility", () => {
  it("gold org gets tier price and the gold-only promotion", async () => {
    const result = await priceForCustomer(tenantId, goldOrgId, [
      { skuId, quantity: 1 },
    ]);
    expect(result.lines[0].baseSource).toBe("TIER");
    expect(result.lines[0].unitBase).toBe("80.00");
    expect(result.lines[0].promotions).toHaveLength(1);
    expect(result.lines[0].finalUnitPrice).toBe("72.00");
  });

  it("silver org gets neither the gold tier price nor the gold promo", async () => {
    const result = await priceForCustomer(tenantId, silverOrgId, [
      { skuId, quantity: 1 },
    ]);
    expect(result.lines[0].baseSource).toBe("STANDARD");
    expect(result.lines[0].promotions).toHaveLength(0);
    expect(result.lines[0].finalUnitPrice).toBe("100.00");
  });

  it("excluded org keeps its tier price but never sees the promotion (§20.3)", async () => {
    const result = await priceForCustomer(tenantId, excludedOrgId, [
      { skuId, quantity: 1 },
    ]);
    expect(result.lines[0].unitBase).toBe("80.00");
    expect(result.lines[0].promotions).toHaveLength(0);
    expect(result.lines[0].finalUnitPrice).toBe("80.00");
  });

  it("expired promotions never load", async () => {
    const result = await priceForCustomer(tenantId, goldOrgId, [
      { skuId, quantity: 1 },
    ]);
    expect(
      result.lines[0].promotions.some((p) => p.name === "Expired promo"),
    ).toBe(false);
  });
});
