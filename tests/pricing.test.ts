// Phase D tests — the pricing pipeline (codex §20, §76 "Pricing").
// computePricing() is pure, so these tests construct contexts directly.
import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  computePricing,
  type PricingContext,
  type PricingPromoInfo,
  type PricingRuleInfo,
  type PricingSkuInfo,
} from "@/server/pricing";

const D = (value: string | number) => new Prisma.Decimal(value);

function sku(partial: Partial<PricingSkuInfo> & { skuId: string }): PricingSkuInfo {
  return {
    skuCode: partial.skuId.toUpperCase(),
    name: partial.skuId,
    familyId: null,
    standardPrice: D(100),
    tierPrice: null,
    negotiatedPrice: null,
    minQuantity: 1,
    ...partial,
  };
}

function context(input: {
  lines: { skuId: string; quantity: number }[];
  skus: PricingSkuInfo[];
  rules?: PricingRuleInfo[];
  promotions?: PricingPromoInfo[];
}): PricingContext {
  return {
    lines: input.lines,
    skus: new Map(input.skus.map((s) => [s.skuId, s])),
    rules: input.rules ?? [],
    promotions: input.promotions ?? [],
  };
}

const percentRule = (
  overrides: Partial<PricingRuleInfo>,
): PricingRuleInfo => ({
  id: "rule1",
  name: "Rule",
  scope: "SAME_SKU",
  threshold: 5,
  discountType: "PERCENT",
  discountValue: D(10),
  skuIds: [],
  familyIds: [],
  ...overrides,
});

const percentPromo = (
  overrides: Partial<PricingPromoInfo>,
): PricingPromoInfo => ({
  id: "promo1",
  name: "Promo",
  benefit: "PERCENT",
  value: D(10),
  minQuantity: null,
  minSubtotal: null,
  stackable: true,
  skuIds: [],
  familyIds: [],
  ...overrides,
});

describe("Stage 1 — base sell price (§20.1)", () => {
  it("standard price when no tier or negotiated price exists", () => {
    const result = computePricing(
      context({
        lines: [{ skuId: "a", quantity: 1 }],
        skus: [sku({ skuId: "a", standardPrice: D(100) })],
      }),
    );
    expect(result.lines[0].baseSource).toBe("STANDARD");
    expect(result.lines[0].finalUnitPrice).toBe("100.00");
  });

  it("tier overrides standard; negotiated overrides tier (100/80/75 example)", () => {
    const tierOnly = computePricing(
      context({
        lines: [{ skuId: "a", quantity: 1 }],
        skus: [sku({ skuId: "a", standardPrice: D(100), tierPrice: D(80) })],
      }),
    );
    expect(tierOnly.lines[0].baseSource).toBe("TIER");
    expect(tierOnly.lines[0].finalUnitPrice).toBe("80.00");

    const negotiated = computePricing(
      context({
        lines: [{ skuId: "a", quantity: 1 }],
        skus: [
          sku({
            skuId: "a",
            standardPrice: D(100),
            tierPrice: D(80),
            negotiatedPrice: D(75),
          }),
        ],
      }),
    );
    expect(negotiated.lines[0].baseSource).toBe("NEGOTIATED");
    expect(negotiated.lines[0].finalUnitPrice).toBe("75.00");
  });
});

describe("Stage 2 — quantity rules (§20.2)", () => {
  it("SAME_SKU: 5 of one SKU qualify; the discount applies per unit", () => {
    const result = computePricing(
      context({
        lines: [{ skuId: "a", quantity: 5 }],
        skus: [sku({ skuId: "a", standardPrice: D(80) })],
        rules: [percentRule({ scope: "SAME_SKU", skuIds: ["a"] })],
      }),
    );
    expect(result.lines[0].quantityRule?.unitDiscount).toBe("8.00");
    expect(result.lines[0].finalUnitPrice).toBe("72.00");
    expect(result.lines[0].lineTotal).toBe("360.00");
  });

  it("SAME_SKU does NOT combine different variants (3+2 fails a 5 threshold)", () => {
    const result = computePricing(
      context({
        lines: [
          { skuId: "a", quantity: 3 },
          { skuId: "b", quantity: 2 },
        ],
        skus: [
          sku({ skuId: "a", familyId: "fam" }),
          sku({ skuId: "b", familyId: "fam" }),
        ],
        rules: [percentRule({ scope: "SAME_SKU", skuIds: ["a", "b"] })],
      }),
    );
    expect(result.lines[0].quantityRule).toBeNull();
    expect(result.lines[1].quantityRule).toBeNull();
  });

  it("FAMILY combines variants within the family to reach the threshold", () => {
    const result = computePricing(
      context({
        lines: [
          { skuId: "a", quantity: 3 },
          { skuId: "b", quantity: 2 },
        ],
        skus: [
          sku({ skuId: "a", familyId: "fam", standardPrice: D(100) }),
          sku({ skuId: "b", familyId: "fam", standardPrice: D(50) }),
        ],
        rules: [percentRule({ scope: "FAMILY", familyIds: ["fam"] })],
      }),
    );
    expect(result.lines[0].finalUnitPrice).toBe("90.00");
    expect(result.lines[1].finalUnitPrice).toBe("45.00");
  });

  it("SELECTED_SKUS combines quantities across the listed SKUs only", () => {
    const result = computePricing(
      context({
        lines: [
          { skuId: "a", quantity: 3 },
          { skuId: "b", quantity: 2 },
          { skuId: "c", quantity: 10 },
        ],
        skus: [sku({ skuId: "a" }), sku({ skuId: "b" }), sku({ skuId: "c" })],
        rules: [percentRule({ scope: "SELECTED_SKUS", skuIds: ["a", "b"] })],
      }),
    );
    expect(result.lines[0].quantityRule).not.toBeNull();
    expect(result.lines[1].quantityRule).not.toBeNull();
    expect(result.lines[2].quantityRule).toBeNull();
  });

  it("quantity discounts compute off the Stage-1 base (tier price)", () => {
    const result = computePricing(
      context({
        lines: [{ skuId: "a", quantity: 5 }],
        skus: [sku({ skuId: "a", standardPrice: D(100), tierPrice: D(80) })],
        rules: [percentRule({ scope: "SAME_SKU", skuIds: ["a"] })],
      }),
    );
    // 10% off $80 tier price = $72, matching the §20.5 snapshot example
    expect(result.lines[0].finalUnitPrice).toBe("72.00");
  });
});

describe("Stage 3 — promotions (§20.3–20.4)", () => {
  it("stackable promotion stacks on top of a quantity discount", () => {
    const result = computePricing(
      context({
        lines: [{ skuId: "a", quantity: 5 }],
        skus: [sku({ skuId: "a", standardPrice: D(100) })],
        rules: [percentRule({ scope: "SAME_SKU", skuIds: ["a"] })],
        promotions: [percentPromo({ stackable: true, value: D(10) })],
      }),
    );
    // 100 → qty 10% → 90 → promo 10% → 81
    expect(result.lines[0].finalUnitPrice).toBe("81.00");
    expect(result.lines[0].quantityRule).not.toBeNull();
    expect(result.lines[0].promotions).toHaveLength(1);
  });

  it("non-stackable promo applies alone only when it beats the stacked path", () => {
    const weakAlone = computePricing(
      context({
        lines: [{ skuId: "a", quantity: 5 }],
        skus: [sku({ skuId: "a", standardPrice: D(100) })],
        rules: [percentRule({ scope: "SAME_SKU", skuIds: ["a"] })],
        promotions: [percentPromo({ stackable: false, value: D(5) })],
      }),
    );
    // Alone: 95. Stacked path (qty only): 90 → stacked wins, promo dropped
    expect(weakAlone.lines[0].finalUnitPrice).toBe("90.00");
    expect(weakAlone.lines[0].promotions).toHaveLength(0);

    const strongAlone = computePricing(
      context({
        lines: [{ skuId: "a", quantity: 5 }],
        skus: [sku({ skuId: "a", standardPrice: D(100) })],
        rules: [percentRule({ scope: "SAME_SKU", skuIds: ["a"] })],
        promotions: [percentPromo({ stackable: false, value: D(20) })],
      }),
    );
    // Alone: 80 beats 90 → non-stackable wins and the quantity rule is dropped
    expect(strongAlone.lines[0].finalUnitPrice).toBe("80.00");
    expect(strongAlone.lines[0].quantityRule).toBeNull();
    expect(strongAlone.lines[0].promotions).toHaveLength(1);
  });

  it("minSubtotal gates the promotion", () => {
    const below = computePricing(
      context({
        lines: [{ skuId: "a", quantity: 1 }],
        skus: [sku({ skuId: "a", standardPrice: D(100) })],
        promotions: [percentPromo({ minSubtotal: D(500) })],
      }),
    );
    expect(below.lines[0].promotions).toHaveLength(0);

    const above = computePricing(
      context({
        lines: [{ skuId: "a", quantity: 5 }],
        skus: [sku({ skuId: "a", standardPrice: D(100) })],
        promotions: [percentPromo({ minSubtotal: D(500) })],
      }),
    );
    expect(above.lines[0].promotions).toHaveLength(1);
  });

  it("scoped promotions only touch matching lines", () => {
    const result = computePricing(
      context({
        lines: [
          { skuId: "a", quantity: 1 },
          { skuId: "b", quantity: 1 },
        ],
        skus: [
          sku({ skuId: "a", familyId: "bpc" }),
          sku({ skuId: "b", familyId: "tb" }),
        ],
        promotions: [percentPromo({ familyIds: ["bpc"] })],
      }),
    );
    expect(result.lines[0].promotions).toHaveLength(1);
    expect(result.lines[1].promotions).toHaveLength(0);
  });

  it("free-shipping promotions set the flag without touching product prices", () => {
    const result = computePricing(
      context({
        lines: [{ skuId: "a", quantity: 1 }],
        skus: [sku({ skuId: "a", standardPrice: D(100) })],
        promotions: [
          percentPromo({
            id: "ship",
            benefit: "FREE_SHIPPING",
            value: null,
            stackable: false,
          }),
        ],
      }),
    );
    expect(result.freeShipping).toBe(true);
    expect(result.freeShippingPromotionIds).toEqual(["ship"]);
    expect(result.lines[0].finalUnitPrice).toBe("100.00");
  });
});

describe("snapshot output (§20.5)", () => {
  it("records every pricing stage for the order-line snapshot", () => {
    const result = computePricing(
      context({
        lines: [{ skuId: "a", quantity: 5 }],
        skus: [
          sku({
            skuId: "a",
            standardPrice: D(100),
            tierPrice: D(80),
            negotiatedPrice: D(75),
          }),
        ],
        rules: [percentRule({ scope: "SAME_SKU", skuIds: ["a"] })],
      }),
    );
    const line = result.lines[0];
    expect(line.standardPrice).toBe("100.00");
    expect(line.tierPrice).toBe("80.00");
    expect(line.negotiatedPrice).toBe("75.00");
    expect(line.baseSource).toBe("NEGOTIATED");
    expect(line.unitBase).toBe("75.00");
    expect(line.quantityRule?.unitDiscount).toBe("7.50");
    expect(line.finalUnitPrice).toBe("67.50");
    expect(line.lineTotal).toBe("337.50");
    expect(result.subtotal).toBe("337.50");
  });
});
