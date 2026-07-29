// Purchasing: sequential PO numbers, receiving updates inventory with a
// PURCHASE adjustment and family lots, over-receiving is rejected, and PO
// status follows received quantities.
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createTenant } from "@/server/tenants";
import { createFamily, createSku } from "@/server/catalog";
import {
  createPurchaseOrder,
  createVendor,
  receivePurchaseOrder,
  setPurchaseOrderStatus,
} from "@/server/purchasing";

const RUN = `po${Date.now()}`;
let tenantId: string;
let actorId: string;
let vendorId: string;
let skuAId: string;
let skuBId: string;
let familyId: string;

beforeAll(async () => {
  const actor = await prisma.user.create({
    data: { email: `${RUN}-actor@test.local`, name: "PO Actor" },
  });
  actorId = actor.id;
  tenantId = (
    await createTenant({ name: "PO T", slug: `${RUN}-t`, actorUserId: actorId })
  ).id;
  vendorId = (
    await createVendor(tenantId, { name: "Acme Peptides" }, actorId)
  ).id;
  const family = await createFamily(tenantId, { name: `${RUN} Fam` }, actorId);
  familyId = family.id;
  skuAId = (
    await createSku(
      tenantId,
      {
        familyId,
        name: "Item A",
        skuCode: `${RUN}-A`,
        basePrice: "10.00",
        quantityOnHand: 5,
      },
      actorId,
    )
  ).id;
  skuBId = (
    await createSku(
      tenantId,
      {
        familyId,
        name: "Item B",
        skuCode: `${RUN}-B`,
        basePrice: "20.00",
        quantityOnHand: 0,
      },
      actorId,
    )
  ).id;
});

describe("purchasing", () => {
  it("creates POs with sequential numbers and validates lines", async () => {
    const first = await createPurchaseOrder(
      tenantId,
      {
        vendorId,
        items: [
          { skuId: skuAId, quantity: 10, unitCost: "4.00" },
          { skuId: skuBId, quantity: 20, unitCost: "8.50" },
        ],
      },
      actorId,
    );
    const second = await createPurchaseOrder(
      tenantId,
      { vendorId, items: [{ skuId: skuAId, quantity: 1, unitCost: "4.00" }] },
      actorId,
    );
    expect(second.poNumber).toBe(first.poNumber + 1);
    await expect(
      createPurchaseOrder(tenantId, { vendorId, items: [] }, actorId),
    ).rejects.toThrow(/line item/);
  });

  it("receives partially, updates inventory + lot, then completes", async () => {
    const { id: poId } = await createPurchaseOrder(
      tenantId,
      {
        vendorId,
        items: [{ skuId: skuAId, quantity: 10, unitCost: "4.00" }],
      },
      actorId,
    );
    await setPurchaseOrderStatus(tenantId, poId, "SENT", actorId);
    const po = await prisma.purchaseOrder.findUniqueOrThrow({
      where: { id: poId },
      include: { items: true },
    });

    // Over-receive rejected atomically
    await expect(
      receivePurchaseOrder(
        tenantId,
        poId,
        [{ itemId: po.items[0].id, quantity: 11 }],
        actorId,
      ),
    ).rejects.toThrow(/outstanding/);

    await receivePurchaseOrder(
      tenantId,
      poId,
      [{ itemId: po.items[0].id, quantity: 4, lotNumber: "LOT-X1" }],
      actorId,
    );
    let sku = await prisma.productSKU.findUniqueOrThrow({
      where: { id: skuAId },
    });
    expect(sku.quantityOnHand).toBe(9); // 5 + 4
    let refreshed = await prisma.purchaseOrder.findUniqueOrThrow({
      where: { id: poId },
    });
    expect(refreshed.status).toBe("PARTIALLY_RECEIVED");
    const lot = await prisma.lot.findFirstOrThrow({
      where: { tenantId, familyId, lotNumber: "LOT-X1" },
    });
    expect(lot.quantity).toBe(4);
    const adjustment = await prisma.inventoryAdjustment.findFirst({
      where: { tenantId, skuId: skuAId, reason: "PURCHASE" },
    });
    expect(adjustment?.delta).toBe(4);

    // Receive the rest into the same lot
    await receivePurchaseOrder(
      tenantId,
      poId,
      [{ itemId: po.items[0].id, quantity: 6, lotNumber: "LOT-X1" }],
      actorId,
    );
    sku = await prisma.productSKU.findUniqueOrThrow({ where: { id: skuAId } });
    expect(sku.quantityOnHand).toBe(15);
    refreshed = await prisma.purchaseOrder.findUniqueOrThrow({
      where: { id: poId },
    });
    expect(refreshed.status).toBe("RECEIVED");
    const toppedUp = await prisma.lot.findFirstOrThrow({
      where: { id: lot.id },
    });
    expect(toppedUp.quantity).toBe(10);
  });

  it("blocks cancelling a received PO", async () => {
    const po = await prisma.purchaseOrder.findFirstOrThrow({
      where: { tenantId, status: "RECEIVED" },
    });
    await expect(
      setPurchaseOrderStatus(tenantId, po.id, "CANCELLED", actorId),
    ).rejects.toThrow(/cannot be cancelled/);
  });
});
