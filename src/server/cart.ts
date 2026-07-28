import { prisma } from "@/lib/prisma";
import { skuVisibilityWhere } from "@/server/catalog-eligibility";
import { priceForCustomer, type PricingResult } from "@/server/pricing";
import type { Cart, CartItem, ProductSKU } from "@/generated/prisma/client";

// Carts (codex §37): organization-scoped, repriced on every read, revalidated
// against eligibility and inventory before payment. Price changes affect
// active carts immediately because nothing is cached — the pricing engine
// runs on load.

export type CartWithItems = Cart & { items: (CartItem & { sku: ProductSKU })[] };

export async function getActiveCart(
  tenantId: string,
  customerOrgId: string,
  userId: string,
): Promise<CartWithItems> {
  const existing = await prisma.cart.findFirst({
    where: { tenantId, customerOrgId, createdByUserId: userId, status: "ACTIVE" },
    include: { items: { include: { sku: true }, orderBy: { id: "asc" } } },
  });
  if (existing) return existing;
  return prisma.cart.create({
    data: { tenantId, customerOrgId, createdByUserId: userId },
    include: { items: { include: { sku: true } } },
  });
}

// Sets a line's quantity (0 removes). Validates the SKU is visible to the
// organization — restrictions and hidden products can never enter a cart.
export async function setCartItem(
  tenantId: string,
  customerOrgId: string,
  userId: string,
  skuId: string,
  quantity: number,
): Promise<void> {
  const cart = await getActiveCart(tenantId, customerOrgId, userId);
  if (quantity <= 0) {
    await prisma.cartItem.deleteMany({ where: { cartId: cart.id, skuId } });
    return;
  }
  const sku = await prisma.productSKU.findFirst({
    where: { ...skuVisibilityWhere(tenantId, customerOrgId), id: skuId },
  });
  if (!sku) throw new Error("This product is not available to your account.");
  await prisma.cartItem.upsert({
    where: { cartId_skuId: { cartId: cart.id, skuId } },
    update: { quantity },
    create: { cartId: cart.id, skuId, quantity },
  });
  await prisma.cart.update({ where: { id: cart.id }, data: {} }); // bump updatedAt
}

export interface CartView {
  cart: CartWithItems;
  pricing: PricingResult | null;
  warnings: string[];
}

// Loads the active cart with fresh pricing and validation warnings
// (min quantities, availability) — shown in the cart UI and re-checked at
// checkout.
export async function loadCartView(
  tenantId: string,
  customerOrgId: string,
  userId: string,
): Promise<CartView> {
  const cart = await getActiveCart(tenantId, customerOrgId, userId);
  if (cart.items.length === 0) {
    return { cart, pricing: null, warnings: [] };
  }
  const warnings: string[] = [];
  for (const item of cart.items) {
    if (item.quantity < item.sku.minQuantity) {
      warnings.push(
        `${item.sku.name}: minimum quantity is ${item.sku.minQuantity}.`,
      );
    }
    if (
      item.sku.trackInventory &&
      item.sku.quantityOnHand < item.quantity &&
      !item.sku.isBundle
    ) {
      warnings.push(
        `${item.sku.name}: only ${Math.max(item.sku.quantityOnHand, 0)} unit(s) currently available.`,
      );
    }
  }
  const pricing = await priceForCustomer(
    tenantId,
    customerOrgId,
    cart.items.map((item) => ({ skuId: item.skuId, quantity: item.quantity })),
  );
  return { cart, pricing, warnings };
}

// Saved carts (§37): snapshot the active cart under a name.
export async function saveCartAs(
  tenantId: string,
  customerOrgId: string,
  userId: string,
  name: string,
): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("A name is required.");
  const cart = await getActiveCart(tenantId, customerOrgId, userId);
  if (cart.items.length === 0) throw new Error("The cart is empty.");
  await prisma.cart.create({
    data: {
      tenantId,
      customerOrgId,
      createdByUserId: userId,
      status: "SAVED",
      name: trimmed,
      items: {
        create: cart.items.map((item) => ({
          skuId: item.skuId,
          quantity: item.quantity,
        })),
      },
    },
  });
}

// Loads a saved cart into the active cart (merging quantities). Items that
// are no longer available are skipped and reported (§26.2 semantics).
export async function loadSavedCart(
  tenantId: string,
  customerOrgId: string,
  userId: string,
  savedCartId: string,
): Promise<string[]> {
  const saved = await prisma.cart.findFirst({
    where: { id: savedCartId, tenantId, customerOrgId, status: "SAVED" },
    include: { items: { include: { sku: true } } },
  });
  if (!saved) throw new Error("Saved cart not found.");
  const skipped: string[] = [];
  for (const item of saved.items) {
    try {
      const active = await getActiveCart(tenantId, customerOrgId, userId);
      const existing = active.items.find((i) => i.skuId === item.skuId);
      await setCartItem(
        tenantId,
        customerOrgId,
        userId,
        item.skuId,
        (existing?.quantity ?? 0) + item.quantity,
      );
    } catch {
      skipped.push(item.sku.name);
    }
  }
  return skipped;
}

export async function listSavedCarts(
  tenantId: string,
  customerOrgId: string,
  userId: string,
) {
  return prisma.cart.findMany({
    where: { tenantId, customerOrgId, createdByUserId: userId, status: "SAVED" },
    include: { _count: { select: { items: true } } },
    orderBy: { createdAt: "desc" },
  });
}
