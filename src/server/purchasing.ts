import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import { emitEvent } from "@/server/events";
import { Prisma } from "@/generated/prisma/client";

// Purchasing: vendors, purchase orders, and receiving. Receiving is the only
// mutation that touches inventory — each received line increments the SKU's
// cached quantity with a PURCHASE adjustment, and can create/increment a
// family lot so COAs can attach to inbound stock.

export async function createVendor(
  tenantId: string,
  input: {
    name: string;
    contactName?: string;
    email?: string;
    phone?: string;
    address?: string;
    notes?: string;
  },
  actorUserId: string,
): Promise<{ id: string }> {
  if (!input.name.trim()) throw new Error("Vendor name is required.");
  const vendor = await prisma.vendor.create({
    data: {
      tenantId,
      name: input.name.trim(),
      contactName: input.contactName?.trim() || null,
      email: input.email?.trim() || null,
      phone: input.phone?.trim() || null,
      address: input.address?.trim() || null,
      notes: input.notes?.trim() || null,
    },
  });
  await audit({
    tenantId,
    actorUserId,
    action: "purchasing.vendor_created",
    entityType: "Vendor",
    entityId: vendor.id,
    newValue: { name: vendor.name },
  });
  return { id: vendor.id };
}

export async function setVendorActive(
  tenantId: string,
  vendorId: string,
  isActive: boolean,
  actorUserId: string,
): Promise<void> {
  await prisma.vendor.update({
    where: { id: vendorId, tenantId },
    data: { isActive },
  });
  await audit({
    tenantId,
    actorUserId,
    action: isActive ? "purchasing.vendor_enabled" : "purchasing.vendor_disabled",
    entityType: "Vendor",
    entityId: vendorId,
  });
}

export async function createPurchaseOrder(
  tenantId: string,
  input: {
    vendorId: string;
    expectedAt?: Date | null;
    notes?: string;
    items: { skuId: string; quantity: number; unitCost: string }[];
  },
  actorUserId: string,
): Promise<{ id: string; poNumber: number }> {
  const items = input.items.filter((item) => item.quantity > 0);
  if (items.length === 0) throw new Error("Add at least one line item.");
  for (const item of items) {
    const cost = Number(item.unitCost);
    if (!Number.isFinite(cost) || cost < 0) {
      throw new Error("Unit cost must be a non-negative number.");
    }
  }

  return prisma.$transaction(async (tx) => {
    const vendor = await tx.vendor.findFirst({
      where: { id: input.vendorId, tenantId, isActive: true },
    });
    if (!vendor) throw new Error("Vendor not found.");
    const skus = await tx.productSKU.findMany({
      where: { id: { in: items.map((item) => item.skuId) }, tenantId },
    });
    if (skus.length !== new Set(items.map((item) => item.skuId)).size) {
      throw new Error("One or more SKUs were not found.");
    }

    const [counter] = await tx.$queryRaw<{ lastPoNumber: number }[]>(
      Prisma.sql`
        INSERT INTO tenant_counters ("tenantId", "lastPoNumber")
        VALUES (${tenantId}, 101)
        ON CONFLICT ("tenantId")
        DO UPDATE SET "lastPoNumber" = tenant_counters."lastPoNumber" + 1
        RETURNING "lastPoNumber"
      `,
    );

    const po = await tx.purchaseOrder.create({
      data: {
        tenantId,
        vendorId: vendor.id,
        poNumber: counter.lastPoNumber,
        expectedAt: input.expectedAt ?? null,
        notes: input.notes?.trim() || null,
        createdById: actorUserId,
        items: {
          create: items.map((item) => ({
            skuId: item.skuId,
            quantityOrdered: item.quantity,
            unitCost: new Prisma.Decimal(Number(item.unitCost).toFixed(2)),
          })),
        },
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "purchasing.po_created",
        entityType: "PurchaseOrder",
        entityId: po.id,
        newValue: {
          poNumber: po.poNumber,
          vendor: vendor.name,
          lines: items.length,
        },
      },
      tx,
    );
    return { id: po.id, poNumber: po.poNumber };
  });
}

export async function setPurchaseOrderStatus(
  tenantId: string,
  poId: string,
  status: "SENT" | "CANCELLED",
  actorUserId: string,
): Promise<void> {
  const po = await prisma.purchaseOrder.findFirst({
    where: { id: poId, tenantId },
  });
  if (!po) throw new Error("Purchase order not found.");
  if (status === "SENT" && po.status !== "DRAFT") {
    throw new Error("Only draft POs can be marked sent.");
  }
  if (
    status === "CANCELLED" &&
    !["DRAFT", "SENT"].includes(po.status)
  ) {
    throw new Error("Received POs cannot be cancelled.");
  }
  await prisma.purchaseOrder.update({
    where: { id: po.id },
    data: { status },
  });
  await audit({
    tenantId,
    actorUserId,
    action: `purchasing.po_${status.toLowerCase()}`,
    entityType: "PurchaseOrder",
    entityId: po.id,
    oldValue: { status: po.status },
    newValue: { status },
  });
}

// Receives quantities against PO lines: increments quantityReceived and the
// SKU's cached inventory (PURCHASE adjustment), optionally creating or
// incrementing a family lot for the received stock.
export async function receivePurchaseOrder(
  tenantId: string,
  poId: string,
  receipts: { itemId: string; quantity: number; lotNumber?: string }[],
  actorUserId: string,
): Promise<void> {
  const lines = receipts.filter((receipt) => receipt.quantity > 0);
  if (lines.length === 0) throw new Error("Enter a quantity to receive.");

  const received = await prisma.$transaction(async (tx) => {
    const po = await tx.purchaseOrder.findFirst({
      where: { id: poId, tenantId },
      include: { items: { include: { sku: true } } },
    });
    if (!po) throw new Error("Purchase order not found.");
    if (["CANCELLED", "RECEIVED"].includes(po.status)) {
      throw new Error(`This PO is ${po.status.toLowerCase()}.`);
    }

    const skuCodes: string[] = [];
    for (const receipt of lines) {
      const item = po.items.find((entry) => entry.id === receipt.itemId);
      if (!item) throw new Error("Line item not found on this PO.");
      const remaining = item.quantityOrdered - item.quantityReceived;
      if (receipt.quantity > remaining) {
        throw new Error(
          `Cannot receive ${receipt.quantity} of ${item.sku.skuCode} — only ${remaining} outstanding.`,
        );
      }
      await tx.purchaseOrderItem.update({
        where: { id: item.id },
        data: { quantityReceived: { increment: receipt.quantity } },
      });
      await tx.productSKU.update({
        where: { id: item.skuId },
        data: { quantityOnHand: { increment: receipt.quantity } },
      });
      await tx.inventoryAdjustment.create({
        data: {
          tenantId,
          skuId: item.skuId,
          delta: receipt.quantity,
          reason: "PURCHASE",
          actorUserId,
          note: `PO-${po.poNumber} receipt`,
        },
      });
      const lotNumber = receipt.lotNumber?.trim();
      if (lotNumber && item.sku.familyId) {
        const existingLot = await tx.lot.findFirst({
          where: { tenantId, familyId: item.sku.familyId, lotNumber },
        });
        if (existingLot) {
          await tx.lot.update({
            where: { id: existingLot.id },
            data: { quantity: { increment: receipt.quantity } },
          });
        } else {
          await tx.lot.create({
            data: {
              tenantId,
              familyId: item.sku.familyId,
              lotNumber,
              quantity: receipt.quantity,
            },
          });
        }
      }
      skuCodes.push(item.sku.skuCode);
    }

    const refreshed = await tx.purchaseOrderItem.findMany({
      where: { poId: po.id },
    });
    const fullyReceived = refreshed.every(
      (item) => item.quantityReceived >= item.quantityOrdered,
    );
    await tx.purchaseOrder.update({
      where: { id: po.id },
      data: { status: fullyReceived ? "RECEIVED" : "PARTIALLY_RECEIVED" },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "purchasing.po_received",
        entityType: "PurchaseOrder",
        entityId: po.id,
        newValue: {
          poNumber: po.poNumber,
          lines: lines.length,
          fullyReceived,
        },
      },
      tx,
    );
    return { skuCodes, poNumber: po.poNumber };
  });

  await emitEvent(tenantId, "inventory.updated", {
    source: "purchase_order",
    poNumber: received.poNumber,
    skuCodes: received.skuCodes,
  });
}
