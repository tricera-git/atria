import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import type { CustomerRoleType } from "@/generated/prisma/client";

// Customer organization / location / membership management. Every mutation is
// tenant-scoped, transactional, and audited. Callers pass the acting user and
// whether they act as tenant staff or as a customer admin.

export async function setOrganizationStatus(
  tenantId: string,
  orgId: string,
  status: "ACTIVE" | "SUSPENDED" | "DECLINED",
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const organization = await tx.customerOrganization.findFirst({
      where: { id: orgId, tenantId },
    });
    if (!organization) throw new Error("Customer not found.");
    if (organization.status === status) return;
    await tx.customerOrganization.update({
      where: { id: organization.id },
      data: { status },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: `customer.${status.toLowerCase()}`,
        entityType: "CustomerOrganization",
        entityId: organization.id,
        oldValue: { status: organization.status },
        newValue: { status },
      },
      tx,
    );
  });
}

export interface LocationInput {
  name: string;
  address1?: string;
  address2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  phone?: string;
  contactName?: string;
}

export async function addLocation(
  tenantId: string,
  orgId: string,
  input: LocationInput,
  actorUserId: string,
): Promise<void> {
  const name = input.name.trim();
  if (!name) throw new Error("Location name is required.");
  await prisma.$transaction(async (tx) => {
    const organization = await tx.customerOrganization.findFirst({
      where: { id: orgId, tenantId },
    });
    if (!organization) throw new Error("Customer not found.");
    const location = await tx.customerLocation.create({
      data: {
        customerOrgId: organization.id,
        name,
        address1: input.address1?.trim() || null,
        address2: input.address2?.trim() || null,
        city: input.city?.trim() || null,
        state: input.state?.trim() || null,
        postalCode: input.postalCode?.trim() || null,
        phone: input.phone?.trim() || null,
        contactName: input.contactName?.trim() || null,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "customer.location_added",
        entityType: "CustomerLocation",
        entityId: location.id,
        newValue: { orgId: organization.id, name },
      },
      tx,
    );
  });
}

export async function setLocationActive(
  tenantId: string,
  orgId: string,
  locationId: string,
  isActive: boolean,
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const location = await tx.customerLocation.findFirst({
      where: {
        id: locationId,
        customerOrgId: orgId,
        organization: { tenantId },
      },
    });
    if (!location) throw new Error("Location not found.");
    await tx.customerLocation.update({
      where: { id: location.id },
      data: { isActive },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: isActive
          ? "customer.location_activated"
          : "customer.location_deactivated",
        entityType: "CustomerLocation",
        entityId: location.id,
      },
      tx,
    );
  });
}

export async function setMembershipRole(
  tenantId: string,
  orgId: string,
  membershipId: string,
  role: CustomerRoleType,
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const membership = await tx.customerMembership.findFirst({
      where: {
        id: membershipId,
        customerOrgId: orgId,
        organization: { tenantId },
      },
    });
    if (!membership) throw new Error("Member not found.");
    if (membership.role === role) return;
    // Never demote the last Owner/Admin — the org would be unmanageable.
    if (membership.role === "OWNER_ADMIN") {
      const owners = await tx.customerMembership.count({
        where: {
          customerOrgId: orgId,
          role: "OWNER_ADMIN",
          status: "ACTIVE",
        },
      });
      if (owners <= 1) {
        throw new Error("An organization needs at least one Owner/Admin.");
      }
    }
    await tx.customerMembership.update({
      where: { id: membership.id },
      data: { role },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "customer.member_role_changed",
        entityType: "CustomerMembership",
        entityId: membership.id,
        oldValue: { role: membership.role },
        newValue: { role },
      },
      tx,
    );
  });
}

export async function setMembershipStatus(
  tenantId: string,
  orgId: string,
  membershipId: string,
  status: "ACTIVE" | "SUSPENDED",
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const membership = await tx.customerMembership.findFirst({
      where: {
        id: membershipId,
        customerOrgId: orgId,
        organization: { tenantId },
      },
    });
    if (!membership) throw new Error("Member not found.");
    if (membership.status === status) return;
    if (membership.role === "OWNER_ADMIN" && status === "SUSPENDED") {
      const owners = await tx.customerMembership.count({
        where: {
          customerOrgId: orgId,
          role: "OWNER_ADMIN",
          status: "ACTIVE",
        },
      });
      if (owners <= 1) {
        throw new Error("An organization needs at least one Owner/Admin.");
      }
    }
    await tx.customerMembership.update({
      where: { id: membership.id },
      data: { status },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action:
          status === "SUSPENDED"
            ? "customer.member_suspended"
            : "customer.member_reactivated",
        entityType: "CustomerMembership",
        entityId: membership.id,
      },
      tx,
    );
  });
}
