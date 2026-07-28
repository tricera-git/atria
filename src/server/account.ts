import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import { getPaymentGateway } from "@/server/payments";

// Address book (§29) and tokenized payment methods (§22/§54), both
// organization-scoped. Payment methods store gateway vault ids only.

export interface AddressInput {
  label: string;
  contactName?: string;
  phone?: string;
  address1: string;
  address2?: string;
  city: string;
  state: string;
  postalCode: string;
  isDefaultShipping?: boolean;
  isDefaultBilling?: boolean;
}

export async function addAddress(
  tenantId: string,
  customerOrgId: string,
  input: AddressInput,
  actorUserId: string,
): Promise<void> {
  if (!input.label.trim() || !input.address1.trim() || !input.city.trim()) {
    throw new Error("Label, street address, and city are required.");
  }
  await prisma.$transaction(async (tx) => {
    if (input.isDefaultShipping) {
      await tx.customerAddress.updateMany({
        where: { customerOrgId },
        data: { isDefaultShipping: false },
      });
    }
    if (input.isDefaultBilling) {
      await tx.customerAddress.updateMany({
        where: { customerOrgId },
        data: { isDefaultBilling: false },
      });
    }
    await tx.customerAddress.create({
      data: {
        tenantId,
        customerOrgId,
        label: input.label.trim(),
        contactName: input.contactName?.trim() || null,
        phone: input.phone?.trim() || null,
        address1: input.address1.trim(),
        address2: input.address2?.trim() || null,
        city: input.city.trim(),
        state: input.state.trim(),
        postalCode: input.postalCode.trim(),
        isDefaultShipping: input.isDefaultShipping ?? false,
        isDefaultBilling: input.isDefaultBilling ?? false,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "account.address_added",
        entityType: "CustomerAddress",
        newValue: { label: input.label, city: input.city },
        metadata: { customerOrgId },
      },
      tx,
    );
  });
}

export async function removeAddress(
  tenantId: string,
  customerOrgId: string,
  addressId: string,
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const address = await tx.customerAddress.findFirst({
      where: { id: addressId, tenantId, customerOrgId },
    });
    if (!address) throw new Error("Address not found.");
    await tx.customerAddress.update({
      where: { id: address.id },
      data: { isActive: false, isDefaultBilling: false, isDefaultShipping: false },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "account.address_removed",
        entityType: "CustomerAddress",
        entityId: address.id,
        metadata: { customerOrgId },
      },
      tx,
    );
  });
}

// Vault a payment method. In production the token comes from the gateway's
// hosted tokenization form; raw card/account data never reaches this server.
export async function addPaymentMethod(
  tenantId: string,
  customerOrgId: string,
  input: {
    type: "CARD" | "ACH";
    token: string;
    label: string;
    last4?: string;
    expMonth?: number;
    expYear?: number;
    makeDefault?: boolean;
  },
  actorUserId: string,
): Promise<void> {
  if (!input.label.trim()) throw new Error("A label is required.");
  if (input.last4 && !/^\d{4}$/.test(input.last4)) {
    throw new Error("last4 must be exactly 4 digits.");
  }
  const vaulted = await getPaymentGateway().vaultMethod({
    tenantId,
    customerOrgId,
    type: input.type,
    token: input.token,
    label: input.label,
    last4: input.last4,
    expMonth: input.expMonth,
    expYear: input.expYear,
  });
  await prisma.$transaction(async (tx) => {
    if (input.makeDefault) {
      await tx.paymentMethod.updateMany({
        where: { customerOrgId },
        data: { isDefault: false },
      });
    }
    const method = await tx.paymentMethod.create({
      data: {
        tenantId,
        customerOrgId,
        type: input.type,
        label: input.label.trim(),
        gatewayCustomerId: vaulted.gatewayCustomerId,
        gatewayMethodId: vaulted.gatewayMethodId,
        last4: input.last4 ?? null,
        expMonth: input.expMonth ?? null,
        expYear: input.expYear ?? null,
        isDefault: input.makeDefault ?? false,
        createdByUserId: actorUserId,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "account.payment_method_added",
        entityType: "PaymentMethod",
        entityId: method.id,
        newValue: { type: input.type, label: input.label, last4: input.last4 ?? null },
        metadata: { customerOrgId, gateway: getPaymentGateway().name },
      },
      tx,
    );
  });
}

export async function removePaymentMethod(
  tenantId: string,
  customerOrgId: string,
  methodId: string,
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const method = await tx.paymentMethod.findFirst({
      where: { id: methodId, tenantId, customerOrgId },
    });
    if (!method) throw new Error("Payment method not found.");
    await tx.paymentMethod.update({
      where: { id: method.id },
      data: { status: "REMOVED", isDefault: false },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "account.payment_method_removed",
        entityType: "PaymentMethod",
        entityId: method.id,
        metadata: { customerOrgId },
      },
      tx,
    );
  });
}
