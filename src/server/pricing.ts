import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";

// Multi-stage pricing pipeline (codex §20 — authoritative).
//
//   Stage 1 — base sell price: negotiated → tier → standard (first wins)
//   Stage 2 — quantity rules: explicit counting scopes; the single best
//             matching rule discounts each line
//   Stage 3 — promotions: stackable promotions apply cumulatively on top of
//             the quantity-discounted price; each non-stackable promotion is
//             evaluated ALONE against the Stage-1 base price, and the cheapest
//             final unit price wins per line. Free-shipping benefits are
//             tracked separately from product discounts (§20.4).
//
// computePricing() is pure — loadPricingContext() does all I/O — so the
// pipeline is directly testable and reusable for carts, checkout repricing,
// and order snapshots (§20.5).

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;

export interface PricingLineInput {
  skuId: string;
  quantity: number;
}

export interface PricingSkuInfo {
  skuId: string;
  skuCode: string;
  name: string;
  familyId: string | null;
  standardPrice: Dec;
  tierPrice: Dec | null;
  negotiatedPrice: Dec | null;
  minQuantity: number;
}

export interface PricingRuleInfo {
  id: string;
  name: string;
  scope: "SAME_SKU" | "SELECTED_SKUS" | "FAMILY" | "SELECTED_FAMILIES";
  threshold: number;
  discountType: "PERCENT" | "FIXED";
  discountValue: Dec;
  skuIds: string[];
  familyIds: string[];
}

export interface PricingPromoInfo {
  id: string;
  name: string;
  benefit: "PERCENT" | "FIXED" | "FREE_SHIPPING";
  value: Dec | null;
  minQuantity: number | null;
  minSubtotal: Dec | null;
  stackable: boolean;
  skuIds: string[];
  familyIds: string[];
}

export interface PricingContext {
  lines: PricingLineInput[];
  skus: Map<string, PricingSkuInfo>;
  rules: PricingRuleInfo[];
  promotions: PricingPromoInfo[];
}

export interface PricedLine {
  skuId: string;
  skuCode: string;
  name: string;
  quantity: number;
  standardPrice: string;
  tierPrice: string | null;
  negotiatedPrice: string | null;
  baseSource: "NEGOTIATED" | "TIER" | "STANDARD";
  unitBase: string;
  quantityRule: { id: string; name: string; unitDiscount: string } | null;
  promotions: { id: string; name: string; unitDiscount: string }[];
  finalUnitPrice: string;
  lineTotal: string;
}

export interface PricingResult {
  lines: PricedLine[];
  subtotal: string;
  freeShipping: boolean;
  freeShippingPromotionIds: string[];
}

const money = (value: Dec): Dec => value.toDecimalPlaces(2);

function unitDiscount(price: Dec, type: "PERCENT" | "FIXED", value: Dec): Dec {
  const discount =
    type === "PERCENT" ? price.mul(value).div(100) : Prisma.Decimal.min(value, price);
  return money(Prisma.Decimal.min(discount, price));
}

function lineMatchesScope(
  sku: PricingSkuInfo,
  skuIds: string[],
  familyIds: string[],
): boolean {
  if (skuIds.length === 0 && familyIds.length === 0) return true;
  if (skuIds.includes(sku.skuId)) return true;
  if (sku.familyId && familyIds.includes(sku.familyId)) return true;
  return false;
}

export function computePricing(context: PricingContext): PricingResult {
  const lines = context.lines.filter((line) => line.quantity > 0);

  // Stage 1 — base sell price
  const bases = lines.map((line) => {
    const sku = context.skus.get(line.skuId);
    if (!sku) throw new Error(`Unknown SKU in pricing input: ${line.skuId}`);
    const baseSource = sku.negotiatedPrice
      ? ("NEGOTIATED" as const)
      : sku.tierPrice
        ? ("TIER" as const)
        : ("STANDARD" as const);
    const unitBase =
      sku.negotiatedPrice ?? sku.tierPrice ?? sku.standardPrice;
    return { line, sku, baseSource, unitBase: money(unitBase) };
  });

  // Stage 2 — quantity rules: pick the single best discount per line
  const quantityPick = new Map<
    string,
    { rule: PricingRuleInfo; discount: Dec }
  >();
  for (const rule of context.rules) {
    for (const base of bases) {
      const { sku } = base;
      let eligible = false;
      let counted = 0;
      if (rule.scope === "SAME_SKU") {
        eligible = rule.skuIds.includes(sku.skuId);
        counted = base.line.quantity;
      } else if (rule.scope === "SELECTED_SKUS") {
        eligible = rule.skuIds.includes(sku.skuId);
        counted = bases
          .filter((b) => rule.skuIds.includes(b.sku.skuId))
          .reduce((sum, b) => sum + b.line.quantity, 0);
      } else if (rule.scope === "FAMILY") {
        eligible = Boolean(sku.familyId && rule.familyIds.includes(sku.familyId));
        counted = bases
          .filter((b) => b.sku.familyId === sku.familyId)
          .reduce((sum, b) => sum + b.line.quantity, 0);
      } else {
        eligible = Boolean(sku.familyId && rule.familyIds.includes(sku.familyId));
        counted = bases
          .filter(
            (b) => b.sku.familyId && rule.familyIds.includes(b.sku.familyId),
          )
          .reduce((sum, b) => sum + b.line.quantity, 0);
      }
      if (!eligible || counted < rule.threshold) continue;
      const discount = unitDiscount(
        base.unitBase,
        rule.discountType,
        rule.discountValue,
      );
      const existing = quantityPick.get(sku.skuId);
      if (!existing || discount.gt(existing.discount)) {
        quantityPick.set(sku.skuId, { rule, discount });
      }
    }
  }

  // Stage 3 — promotions
  const stackable = context.promotions.filter(
    (promo) => promo.stackable && promo.benefit !== "FREE_SHIPPING",
  );
  const nonStackable = context.promotions.filter(
    (promo) => !promo.stackable && promo.benefit !== "FREE_SHIPPING",
  );
  const freeShippingPromos = context.promotions.filter(
    (promo) => promo.benefit === "FREE_SHIPPING",
  );

  function promoGatesPass(promo: PricingPromoInfo): boolean {
    const matching = bases.filter((base) =>
      lineMatchesScope(base.sku, promo.skuIds, promo.familyIds),
    );
    if (matching.length === 0) return false;
    if (promo.minQuantity) {
      const totalQty = matching.reduce((sum, b) => sum + b.line.quantity, 0);
      if (totalQty < promo.minQuantity) return false;
    }
    if (promo.minSubtotal) {
      const subtotal = matching.reduce(
        (sum, b) => sum.add(b.unitBase.mul(b.line.quantity)),
        new D(0),
      );
      if (subtotal.lt(promo.minSubtotal)) return false;
    }
    return true;
  }

  const activeStackable = stackable.filter(promoGatesPass);
  const activeNonStackable = nonStackable.filter(promoGatesPass);
  const freeShippingIds = freeShippingPromos
    .filter(promoGatesPass)
    .map((promo) => promo.id);

  const pricedLines: PricedLine[] = bases.map((base) => {
    const { sku, line, unitBase, baseSource } = base;
    const picked = quantityPick.get(sku.skuId) ?? null;

    // Candidate A: quantity discount + stackable promotions applied in order
    let stackedPrice = picked ? money(unitBase.sub(picked.discount)) : unitBase;
    const stackedPromos: { id: string; name: string; unitDiscount: string }[] =
      [];
    for (const promo of activeStackable) {
      if (!lineMatchesScope(sku, promo.skuIds, promo.familyIds)) continue;
      const discount = unitDiscount(
        stackedPrice,
        promo.benefit === "PERCENT" ? "PERCENT" : "FIXED",
        promo.value ?? new D(0),
      );
      if (discount.lte(0)) continue;
      stackedPromos.push({
        id: promo.id,
        name: promo.name,
        unitDiscount: discount.toFixed(2),
      });
      stackedPrice = money(stackedPrice.sub(discount));
    }

    // Candidate B: each non-stackable promotion evaluated alone on unitBase
    let bestAlone: {
      promo: PricingPromoInfo;
      price: Dec;
      discount: Dec;
    } | null = null;
    for (const promo of activeNonStackable) {
      if (!lineMatchesScope(sku, promo.skuIds, promo.familyIds)) continue;
      const discount = unitDiscount(
        unitBase,
        promo.benefit === "PERCENT" ? "PERCENT" : "FIXED",
        promo.value ?? new D(0),
      );
      const price = money(unitBase.sub(discount));
      if (!bestAlone || price.lt(bestAlone.price)) {
        bestAlone = { promo, price, discount };
      }
    }

    const useAlone = bestAlone !== null && bestAlone.price.lt(stackedPrice);
    const finalUnit = useAlone ? bestAlone!.price : stackedPrice;

    return {
      skuId: sku.skuId,
      skuCode: sku.skuCode,
      name: sku.name,
      quantity: line.quantity,
      standardPrice: sku.standardPrice.toFixed(2),
      tierPrice: sku.tierPrice?.toFixed(2) ?? null,
      negotiatedPrice: sku.negotiatedPrice?.toFixed(2) ?? null,
      baseSource,
      unitBase: unitBase.toFixed(2),
      quantityRule:
        !useAlone && picked
          ? {
              id: picked.rule.id,
              name: picked.rule.name,
              unitDiscount: picked.discount.toFixed(2),
            }
          : null,
      promotions: useAlone
        ? [
            {
              id: bestAlone!.promo.id,
              name: bestAlone!.promo.name,
              unitDiscount: bestAlone!.discount.toFixed(2),
            },
          ]
        : stackedPromos,
      finalUnitPrice: finalUnit.toFixed(2),
      lineTotal: money(finalUnit.mul(line.quantity)).toFixed(2),
    };
  });

  const subtotal = pricedLines.reduce(
    (sum, line) => sum.add(new D(line.lineTotal)),
    new D(0),
  );

  return {
    lines: pricedLines,
    subtotal: subtotal.toFixed(2),
    freeShipping: freeShippingIds.length > 0,
    freeShippingPromotionIds: freeShippingIds,
  };
}

// ─── Context loader ──────────────────────────────────────────────────────────

export async function loadPricingContext(
  tenantId: string,
  customerOrgId: string,
  lines: PricingLineInput[],
  at: Date = new Date(),
): Promise<PricingContext> {
  const skuIds = [...new Set(lines.map((line) => line.skuId))];
  const org = await prisma.customerOrganization.findFirst({
    where: { id: customerOrgId, tenantId },
  });
  if (!org) throw new Error("Customer organization not found.");

  const [skus, tierPrices, overrides, rules, promotions] = await Promise.all([
    prisma.productSKU.findMany({
      where: { tenantId, id: { in: skuIds } },
    }),
    org.tierId
      ? prisma.tierPrice.findMany({
          where: { tenantId, tierId: org.tierId, skuId: { in: skuIds } },
        })
      : Promise.resolve([]),
    prisma.customerPriceOverride.findMany({
      where: { tenantId, customerOrgId, skuId: { in: skuIds } },
    }),
    prisma.quantityRule.findMany({
      where: {
        tenantId,
        isActive: true,
        OR: [{ startsAt: null }, { startsAt: { lte: at } }],
        AND: [{ OR: [{ endsAt: null }, { endsAt: { gte: at } }] }],
      },
      include: { skus: true, families: true },
    }),
    prisma.promotion.findMany({
      where: {
        tenantId,
        isActive: true,
        OR: [{ startsAt: null }, { startsAt: { lte: at } }],
        AND: [{ OR: [{ endsAt: null }, { endsAt: { gte: at } }] }],
      },
      include: { skus: true, families: true },
    }),
  ]);

  const tierPriceBySku = new Map(tierPrices.map((tp) => [tp.skuId, tp.price]));
  const overrideBySku = new Map(overrides.map((o) => [o.skuId, o.price]));
  const skuMap = new Map<string, PricingSkuInfo>(
    skus.map((sku) => [
      sku.id,
      {
        skuId: sku.id,
        skuCode: sku.skuCode,
        name: sku.name,
        familyId: sku.familyId,
        standardPrice: sku.basePrice,
        tierPrice: tierPriceBySku.get(sku.id) ?? null,
        negotiatedPrice: overrideBySku.get(sku.id) ?? null,
        minQuantity: sku.minQuantity,
      },
    ]),
  );

  const tierEligible = (eligibleTierIds: string[]) =>
    eligibleTierIds.length === 0 ||
    (org.tierId !== null && eligibleTierIds.includes(org.tierId));

  return {
    lines,
    skus: skuMap,
    rules: rules
      .filter(
        (rule) =>
          tierEligible(rule.eligibleTierIds) &&
          !rule.excludedOrgIds.includes(customerOrgId),
      )
      .map((rule) => ({
        id: rule.id,
        name: rule.name,
        scope: rule.scope,
        threshold: rule.threshold,
        discountType: rule.discountType,
        discountValue: rule.discountValue,
        skuIds: rule.skus.map((s) => s.skuId),
        familyIds: rule.families.map((f) => f.familyId),
      })),
    promotions: promotions
      .filter(
        (promo) =>
          tierEligible(promo.eligibleTierIds) &&
          !(org.tierId && promo.excludedTierIds.includes(org.tierId)) &&
          !promo.excludedOrgIds.includes(customerOrgId) &&
          (promo.eligibleOrgIds.length === 0 ||
            promo.eligibleOrgIds.includes(customerOrgId)),
      )
      .map((promo) => ({
        id: promo.id,
        name: promo.name,
        benefit: promo.benefit,
        value: promo.value,
        minQuantity: promo.minQuantity,
        minSubtotal: promo.minSubtotal,
        stackable: promo.stackable,
        skuIds: promo.skus.map((s) => s.skuId),
        familyIds: promo.families.map((f) => f.familyId),
      })),
  };
}

export async function priceForCustomer(
  tenantId: string,
  customerOrgId: string,
  lines: PricingLineInput[],
): Promise<PricingResult> {
  const context = await loadPricingContext(tenantId, customerOrgId, lines);
  return computePricing(context);
}

// Convenience: resolve each SKU's effective unit price at quantity 1 (for
// storefront display). Quantity/promo messaging still shows separately.
export async function unitPricesForCustomer(
  tenantId: string,
  customerOrgId: string,
  skuIds: string[],
): Promise<Map<string, PricedLine>> {
  if (skuIds.length === 0) return new Map();
  const result = await priceForCustomer(
    tenantId,
    customerOrgId,
    skuIds.map((skuId) => ({ skuId, quantity: 1 })),
  );
  return new Map(result.lines.map((line) => [line.skuId, line]));
}
