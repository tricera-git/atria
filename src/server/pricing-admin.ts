import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import { emitEvent } from "@/server/events";
import { Prisma } from "@/generated/prisma/client";
import type {
  AdjustKind,
  DiscountType,
  PromoBenefit,
  QuantityScope,
  SpendBasis,
  TierMode,
} from "@/generated/prisma/client";

// Price control operations (codex §20.6–§20.7, §21). Every mutation is
// tenant-scoped, transactional, and writes a price-audit entry with old/new
// values, actor, scope, and effective date where relevant.

function parseMoney(value: string, label: string): Prisma.Decimal {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`${label} must be a non-negative number.`);
  }
  return new Prisma.Decimal(parsed.toFixed(2));
}

// ─── Tiers (§21) ─────────────────────────────────────────────────────────────

export async function createTier(
  tenantId: string,
  input: {
    name: string;
    rank: number;
    minSpend?: string;
    spendBasis?: SpendBasis;
    trailingMonths?: number;
  },
  actorUserId: string,
): Promise<void> {
  const name = input.name.trim();
  if (!name) throw new Error("Tier name is required.");
  await prisma.$transaction(async (tx) => {
    const tier = await tx.tier.create({
      data: {
        tenantId,
        name,
        rank: input.rank,
        minSpend: input.minSpend ? parseMoney(input.minSpend, "Minimum spend") : null,
        spendBasis: input.spendBasis ?? "LIFETIME",
        trailingMonths:
          input.spendBasis === "TRAILING_MONTHS"
            ? (input.trailingMonths ?? 12)
            : null,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "tier.created",
        entityType: "Tier",
        entityId: tier.id,
        newValue: { name, rank: input.rank, minSpend: input.minSpend ?? null },
      },
      tx,
    );
  });
}

// Manual tier assignment / override mode (§21.1). With MANUAL_OVERRIDE the
// assigned tier is preserved; qualification metrics keep computing in the
// background and automation resumes when the override is removed (Phase E,
// once orders provide spend).
export async function assignCustomerTier(
  tenantId: string,
  customerOrgId: string,
  input: { tierId: string | null; tierMode: TierMode },
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const org = await tx.customerOrganization.findFirst({
      where: { id: customerOrgId, tenantId },
      include: { tier: true },
    });
    if (!org) throw new Error("Customer not found.");
    if (input.tierId) {
      const tier = await tx.tier.findFirst({
        where: { id: input.tierId, tenantId },
      });
      if (!tier) throw new Error("Tier not found.");
    }
    await tx.customerOrganization.update({
      where: { id: org.id },
      data: { tierId: input.tierId, tierMode: input.tierMode },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "customer.tier_assigned",
        entityType: "CustomerOrganization",
        entityId: org.id,
        oldValue: { tier: org.tier?.name ?? null, tierMode: org.tierMode },
        newValue: { tierId: input.tierId, tierMode: input.tierMode },
      },
      tx,
    );
  });
  const newTier = input.tierId
    ? await prisma.tier.findFirst({ where: { id: input.tierId, tenantId } })
    : null;
  await emitEvent(tenantId, "customer.tier_changed", {
    customerOrgId,
    toTier: newTier?.name ?? null,
    source: "manual_assignment",
  });
}

// ─── Tier & negotiated prices (§20.1) ────────────────────────────────────────

export async function setTierPrice(
  tenantId: string,
  tierId: string,
  skuId: string,
  price: string | null,
  actorUserId: string | null,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const tier = await tx.tier.findFirst({ where: { id: tierId, tenantId } });
    if (!tier) throw new Error("Tier not found.");
    const sku = await tx.productSKU.findFirst({
      where: { id: skuId, tenantId },
    });
    if (!sku) throw new Error("SKU not found.");
    const existing = await tx.tierPrice.findUnique({
      where: { tierId_skuId: { tierId, skuId } },
    });
    if (price === null || price === "") {
      if (!existing) return;
      await tx.tierPrice.delete({ where: { id: existing.id } });
      await audit(
        {
          tenantId,
          actorUserId,
          action: "price.changed",
          entityType: "TierPrice",
          entityId: existing.id,
          oldValue: { price: existing.price.toString() },
          newValue: { price: null },
          metadata: { scope: "tier", tier: tier.name, sku: sku.skuCode },
        },
        tx,
      );
      return;
    }
    const parsed = parseMoney(price, "Tier price");
    if (existing && existing.price.equals(parsed)) return;
    const saved = existing
      ? await tx.tierPrice.update({
          where: { id: existing.id },
          data: { price: parsed },
        })
      : await tx.tierPrice.create({
          data: { tenantId, tierId, skuId, price: parsed },
        });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "price.changed",
        entityType: "TierPrice",
        entityId: saved.id,
        oldValue: { price: existing?.price.toString() ?? null },
        newValue: { price: parsed.toString() },
        metadata: { scope: "tier", tier: tier.name, sku: sku.skuCode },
      },
      tx,
    );
  });
}

export async function setNegotiatedPrice(
  tenantId: string,
  customerOrgId: string,
  skuId: string,
  price: string | null,
  note: string,
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const org = await tx.customerOrganization.findFirst({
      where: { id: customerOrgId, tenantId },
    });
    if (!org) throw new Error("Customer not found.");
    const sku = await tx.productSKU.findFirst({
      where: { id: skuId, tenantId },
    });
    if (!sku) throw new Error("SKU not found.");
    const existing = await tx.customerPriceOverride.findUnique({
      where: { customerOrgId_skuId: { customerOrgId, skuId } },
    });
    if (price === null || price === "") {
      if (!existing) return;
      await tx.customerPriceOverride.delete({ where: { id: existing.id } });
      await audit(
        {
          tenantId,
          actorUserId,
          action: "price.changed",
          entityType: "CustomerPriceOverride",
          entityId: existing.id,
          oldValue: { price: existing.price.toString() },
          newValue: { price: null },
          metadata: { scope: "negotiated", customer: org.legalName, sku: sku.skuCode },
        },
        tx,
      );
      return;
    }
    const parsed = parseMoney(price, "Negotiated price");
    const saved = existing
      ? await tx.customerPriceOverride.update({
          where: { id: existing.id },
          data: { price: parsed, note: note.trim() || null },
        })
      : await tx.customerPriceOverride.create({
          data: {
            tenantId,
            customerOrgId,
            skuId,
            price: parsed,
            note: note.trim() || null,
          },
        });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "price.changed",
        entityType: "CustomerPriceOverride",
        entityId: saved.id,
        oldValue: { price: existing?.price.toString() ?? null },
        newValue: { price: parsed.toString(), note: note.trim() || null },
        metadata: { scope: "negotiated", customer: org.legalName, sku: sku.skuCode },
      },
      tx,
    );
  });
}

// ─── Quantity rules (§20.2) ──────────────────────────────────────────────────

export async function createQuantityRule(
  tenantId: string,
  input: {
    name: string;
    scope: QuantityScope;
    threshold: number;
    discountType: DiscountType;
    discountValue: string;
    skuIds: string[];
    familyIds: string[];
    eligibleTierIds: string[];
    excludedOrgIds: string[];
    stackable: boolean;
    startsAt?: string;
    endsAt?: string;
  },
  actorUserId: string,
): Promise<void> {
  if (!input.name.trim()) throw new Error("Rule name is required.");
  if (input.threshold < 2) throw new Error("Threshold must be at least 2.");
  const usesSkus = input.scope === "SAME_SKU" || input.scope === "SELECTED_SKUS";
  if (usesSkus && input.skuIds.length === 0) {
    throw new Error("Select at least one SKU for this scope.");
  }
  if (!usesSkus && input.familyIds.length === 0) {
    throw new Error("Select at least one family for this scope.");
  }
  await prisma.$transaction(async (tx) => {
    const rule = await tx.quantityRule.create({
      data: {
        tenantId,
        name: input.name.trim(),
        scope: input.scope,
        threshold: input.threshold,
        discountType: input.discountType,
        discountValue: parseMoney(input.discountValue, "Discount value"),
        stackable: input.stackable,
        eligibleTierIds: input.eligibleTierIds,
        excludedOrgIds: input.excludedOrgIds,
        startsAt: input.startsAt ? new Date(input.startsAt) : null,
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
        skus: usesSkus
          ? { create: input.skuIds.map((skuId) => ({ skuId })) }
          : undefined,
        families: !usesSkus
          ? { create: input.familyIds.map((familyId) => ({ familyId })) }
          : undefined,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "pricing.quantity_rule_created",
        entityType: "QuantityRule",
        entityId: rule.id,
        newValue: {
          name: input.name,
          scope: input.scope,
          threshold: input.threshold,
          discount: `${input.discountValue} ${input.discountType}`,
        },
      },
      tx,
    );
  });
}

export async function setQuantityRuleActive(
  tenantId: string,
  ruleId: string,
  isActive: boolean,
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const rule = await tx.quantityRule.findFirst({
      where: { id: ruleId, tenantId },
    });
    if (!rule) throw new Error("Rule not found.");
    await tx.quantityRule.update({ where: { id: rule.id }, data: { isActive } });
    await audit(
      {
        tenantId,
        actorUserId,
        action: isActive
          ? "pricing.quantity_rule_enabled"
          : "pricing.quantity_rule_disabled",
        entityType: "QuantityRule",
        entityId: rule.id,
      },
      tx,
    );
  });
}

// ─── Promotions (§20.3) ──────────────────────────────────────────────────────

export async function createPromotion(
  tenantId: string,
  input: {
    name: string;
    benefit: PromoBenefit;
    value?: string;
    minQuantity?: number;
    minSubtotal?: string;
    stackable: boolean;
    skuIds: string[];
    familyIds: string[];
    eligibleTierIds: string[];
    excludedTierIds: string[];
    eligibleOrgIds: string[];
    excludedOrgIds: string[];
    startsAt?: string;
    endsAt?: string;
  },
  actorUserId: string,
): Promise<void> {
  if (!input.name.trim()) throw new Error("Promotion name is required.");
  if (input.benefit !== "FREE_SHIPPING" && !input.value) {
    throw new Error("Discount value is required.");
  }
  await prisma.$transaction(async (tx) => {
    const promotion = await tx.promotion.create({
      data: {
        tenantId,
        name: input.name.trim(),
        benefit: input.benefit,
        value: input.value ? parseMoney(input.value, "Value") : null,
        minQuantity: input.minQuantity || null,
        minSubtotal: input.minSubtotal
          ? parseMoney(input.minSubtotal, "Minimum subtotal")
          : null,
        stackable: input.stackable,
        eligibleTierIds: input.eligibleTierIds,
        excludedTierIds: input.excludedTierIds,
        eligibleOrgIds: input.eligibleOrgIds,
        excludedOrgIds: input.excludedOrgIds,
        startsAt: input.startsAt ? new Date(input.startsAt) : null,
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
        skus: input.skuIds.length
          ? { create: input.skuIds.map((skuId) => ({ skuId })) }
          : undefined,
        families: input.familyIds.length
          ? { create: input.familyIds.map((familyId) => ({ familyId })) }
          : undefined,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "pricing.promotion_created",
        entityType: "Promotion",
        entityId: promotion.id,
        newValue: {
          name: input.name,
          benefit: input.benefit,
          value: input.value ?? null,
          stackable: input.stackable,
        },
      },
      tx,
    );
  });
}

export async function setPromotionActive(
  tenantId: string,
  promotionId: string,
  isActive: boolean,
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const promotion = await tx.promotion.findFirst({
      where: { id: promotionId, tenantId },
    });
    if (!promotion) throw new Error("Promotion not found.");
    await tx.promotion.update({
      where: { id: promotion.id },
      data: { isActive },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: isActive
          ? "pricing.promotion_enabled"
          : "pricing.promotion_disabled",
        entityType: "Promotion",
        entityId: promotion.id,
      },
      tx,
    );
  });
}

// ─── Scheduled & bulk changes (§20.6) ────────────────────────────────────────

export async function schedulePriceChange(
  tenantId: string,
  input: {
    scope: "STANDARD_SKU" | "TIER_BULK";
    skuId?: string;
    tierId?: string;
    adjust: AdjustKind;
    value: string;
    effectiveAt: string;
    note?: string;
  },
  actorUserId: string,
): Promise<void> {
  if (input.scope === "STANDARD_SKU" && !input.skuId) {
    throw new Error("A SKU is required.");
  }
  if (input.scope === "TIER_BULK") {
    if (!input.tierId) throw new Error("A tier is required.");
    if (input.adjust !== "PERCENT") {
      throw new Error("Tier-wide bulk changes must be percentage adjustments.");
    }
  }
  const value = new Prisma.Decimal(Number(input.value).toFixed(2));
  if (!Number.isFinite(Number(input.value))) {
    throw new Error("Value must be a number.");
  }
  const effectiveAt = new Date(input.effectiveAt);
  if (Number.isNaN(effectiveAt.getTime())) {
    throw new Error("Effective date is invalid.");
  }
  await prisma.$transaction(async (tx) => {
    const change = await tx.scheduledPriceChange.create({
      data: {
        tenantId,
        scope: input.scope,
        skuId: input.skuId ?? null,
        tierId: input.tierId ?? null,
        adjust: input.adjust,
        value,
        effectiveAt,
        note: input.note?.trim() || null,
        createdById: actorUserId,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "pricing.change_scheduled",
        entityType: "ScheduledPriceChange",
        entityId: change.id,
        newValue: {
          scope: input.scope,
          adjust: input.adjust,
          value: value.toString(),
          effectiveAt: effectiveAt.toISOString(),
        },
      },
      tx,
    );
  });
}

// Applies all due, unapplied changes. Invoked from the admin pricing screens
// today; a background worker takes over in Phase H. Price changes affect
// carts immediately — checkout always reprices (§20.6).
export async function applyDueScheduledPriceChanges(
  tenantId: string,
  actorUserId: string | null,
): Promise<number> {
  const due = await prisma.scheduledPriceChange.findMany({
    where: { tenantId, appliedAt: null, effectiveAt: { lte: new Date() } },
    orderBy: { effectiveAt: "asc" },
  });
  let applied = 0;
  for (const change of due) {
    await prisma.$transaction(async (tx) => {
      // Re-claim inside the transaction so concurrent appliers can't double-apply
      const claimed = await tx.scheduledPriceChange.updateMany({
        where: { id: change.id, appliedAt: null },
        data: { appliedAt: new Date() },
      });
      if (claimed.count === 0) return;

      if (change.scope === "STANDARD_SKU" && change.skuId) {
        const sku = await tx.productSKU.findFirst({
          where: { id: change.skuId, tenantId },
        });
        if (!sku) return;
        const newPrice =
          change.adjust === "SET"
            ? change.value
            : sku.basePrice
                .mul(new Prisma.Decimal(100).add(change.value))
                .div(100)
                .toDecimalPlaces(2);
        await tx.productSKU.update({
          where: { id: sku.id },
          data: { basePrice: newPrice },
        });
        await audit(
          {
            tenantId,
            actorUserId,
            actorType: actorUserId ? "USER" : "SYSTEM",
            action: "price.changed",
            entityType: "ProductSKU",
            entityId: sku.id,
            oldValue: { basePrice: sku.basePrice.toString() },
            newValue: { basePrice: newPrice.toString() },
            metadata: {
              scope: "standard",
              scheduledChangeId: change.id,
              note: change.note,
            },
          },
          tx,
        );
      } else if (change.scope === "TIER_BULK" && change.tierId) {
        const tierPrices = await tx.tierPrice.findMany({
          where: { tenantId, tierId: change.tierId },
        });
        for (const tierPrice of tierPrices) {
          const newPrice = tierPrice.price
            .mul(new Prisma.Decimal(100).add(change.value))
            .div(100)
            .toDecimalPlaces(2);
          await tx.tierPrice.update({
            where: { id: tierPrice.id },
            data: { price: newPrice },
          });
          await audit(
            {
              tenantId,
              actorUserId,
              actorType: actorUserId ? "USER" : "SYSTEM",
              action: "price.changed",
              entityType: "TierPrice",
              entityId: tierPrice.id,
              oldValue: { price: tierPrice.price.toString() },
              newValue: { price: newPrice.toString() },
              metadata: {
                scope: "tier_bulk",
                scheduledChangeId: change.id,
                note: change.note,
              },
            },
            tx,
          );
        }
      }
      applied += 1;
    });
  }
  return applied;
}
