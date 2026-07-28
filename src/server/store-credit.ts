import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { audit } from "@/server/audit";
import { emitEvent } from "@/server/events";
import type { StoreCreditType } from "@/generated/prisma/client";

// Store credit (codex §25): a ledger, never a balance field. Every mutation
// locks the customer-organization row first, so concurrent checkouts or
// grants can never double-spend or misorder balanceAfter.

export type TxClient = Prisma.TransactionClient;

// Must be called inside a transaction. Locks the org row and returns the
// current balance.
export async function lockedBalance(
  tx: TxClient,
  tenantId: string,
  customerOrgId: string,
): Promise<Prisma.Decimal> {
  const rows = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT id FROM customer_organizations
    WHERE id = ${customerOrgId} AND "tenantId" = ${tenantId}
    FOR UPDATE
  `);
  if (rows.length === 0) throw new Error("Customer not found.");
  const aggregate = await tx.storeCreditLedger.aggregate({
    where: { tenantId, customerOrgId },
    _sum: { amount: true },
  });
  return aggregate._sum.amount ?? new Prisma.Decimal(0);
}

export async function writeLedgerEntry(
  tx: TxClient,
  input: {
    tenantId: string;
    customerOrgId: string;
    amount: Prisma.Decimal;
    type: StoreCreditType;
    orderId?: string | null;
    returnId?: string | null;
    actorUserId?: string | null;
    note?: string | null;
    balanceBefore: Prisma.Decimal;
  },
): Promise<Prisma.Decimal> {
  const balanceAfter = input.balanceBefore.add(input.amount);
  if (balanceAfter.lt(0)) {
    throw new Error("Insufficient store credit.");
  }
  await tx.storeCreditLedger.create({
    data: {
      tenantId: input.tenantId,
      customerOrgId: input.customerOrgId,
      amount: input.amount,
      type: input.type,
      orderId: input.orderId ?? null,
      returnId: input.returnId ?? null,
      actorUserId: input.actorUserId ?? null,
      note: input.note ?? null,
      balanceAfter,
    },
  });
  return balanceAfter;
}

export async function storeCreditBalance(
  tenantId: string,
  customerOrgId: string,
): Promise<Prisma.Decimal> {
  const aggregate = await prisma.storeCreditLedger.aggregate({
    where: { tenantId, customerOrgId },
    _sum: { amount: true },
  });
  return aggregate._sum.amount ?? new Prisma.Decimal(0);
}

// Grants credit (refund credit, partial fulfillment, or an authorized manual
// adjustment) with its own transaction + audit entry.
export async function grantStoreCredit(input: {
  tenantId: string;
  customerOrgId: string;
  amount: string | Prisma.Decimal;
  type: Exclude<StoreCreditType, "ORDER_APPLIED">;
  orderId?: string;
  returnId?: string;
  note?: string;
  actorUserId: string | null;
}): Promise<void> {
  const amount = new Prisma.Decimal(input.amount).toDecimalPlaces(2);
  if (amount.lte(0)) throw new Error("Credit amount must be positive.");
  await prisma.$transaction(async (tx) => {
    const balance = await lockedBalance(
      tx,
      input.tenantId,
      input.customerOrgId,
    );
    const balanceAfter = await writeLedgerEntry(tx, {
      tenantId: input.tenantId,
      customerOrgId: input.customerOrgId,
      amount,
      type: input.type,
      orderId: input.orderId,
      returnId: input.returnId,
      actorUserId: input.actorUserId,
      note: input.note,
      balanceBefore: balance,
    });
    await audit(
      {
        tenantId: input.tenantId,
        actorUserId: input.actorUserId,
        actorType: input.actorUserId ? "USER" : "SYSTEM",
        action: "store_credit.granted",
        entityType: "CustomerOrganization",
        entityId: input.customerOrgId,
        newValue: {
          amount: amount.toString(),
          type: input.type,
          balanceAfter: balanceAfter.toString(),
        },
        metadata: { orderId: input.orderId ?? null, returnId: input.returnId ?? null },
      },
      tx,
    );
  });
  await emitEvent(input.tenantId, "store_credit.created", {
    customerOrgId: input.customerOrgId,
    amount: Number(amount),
    creditType: input.type,
  });
}
