import { prisma } from "@/lib/prisma";
import { isPermissionKey } from "@/lib/permissions";
import { audit } from "@/server/audit";
import { hashPassword } from "@/server/auth/password";

export interface AddStaffInput {
  tenantId: string;
  email: string;
  name: string;
  roleId: string;
  password?: string;
  actorUserId: string;
}

// Adds a staff member. Reuses an existing global identity when the email is
// already registered (one identity across tenants — codex §2.2); otherwise
// creates the user.
export async function addStaffMember(input: AddStaffInput): Promise<void> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  if (!email.includes("@")) throw new Error("A valid email is required.");
  if (!name) throw new Error("Name is required.");

  const role = await prisma.staffRole.findFirst({
    where: { id: input.roleId, tenantId: input.tenantId },
  });
  if (!role) throw new Error("Role not found for this tenant.");

  const passwordHash = input.password
    ? await hashPassword(input.password)
    : null;

  await prisma.$transaction(async (tx) => {
    let user = await tx.user.findUnique({ where: { email } });
    if (!user) {
      user = await tx.user.create({ data: { email, name, passwordHash } });
    } else if (!user.passwordHash && passwordHash) {
      user = await tx.user.update({
        where: { id: user.id },
        data: { passwordHash },
      });
    }

    const existing = await tx.tenantStaffMembership.findUnique({
      where: {
        tenantId_userId: { tenantId: input.tenantId, userId: user.id },
      },
    });
    if (existing) {
      throw new Error("This user is already a staff member of this tenant.");
    }

    const membership = await tx.tenantStaffMembership.create({
      data: { tenantId: input.tenantId, userId: user.id, roleId: role.id },
    });
    await audit(
      {
        tenantId: input.tenantId,
        actorUserId: input.actorUserId,
        action: "staff.added",
        entityType: "TenantStaffMembership",
        entityId: membership.id,
        newValue: { email, name, role: role.name },
      },
      tx,
    );
  });
}

export async function setStaffRole(
  tenantId: string,
  membershipId: string,
  roleId: string,
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // Scope both membership and role lookups to the tenant.
    const membership = await tx.tenantStaffMembership.findFirst({
      where: { id: membershipId, tenantId },
      include: { role: true },
    });
    if (!membership) throw new Error("Staff member not found.");
    const role = await tx.staffRole.findFirst({
      where: { id: roleId, tenantId },
    });
    if (!role) throw new Error("Role not found.");
    if (membership.roleId === role.id) return;

    await tx.tenantStaffMembership.update({
      where: { id: membership.id },
      data: { roleId: role.id },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "staff.role_changed",
        entityType: "TenantStaffMembership",
        entityId: membership.id,
        oldValue: { role: membership.role.name },
        newValue: { role: role.name },
      },
      tx,
    );
  });
}

export async function setStaffStatus(
  tenantId: string,
  membershipId: string,
  status: "ACTIVE" | "SUSPENDED",
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const membership = await tx.tenantStaffMembership.findFirst({
      where: { id: membershipId, tenantId },
    });
    if (!membership) throw new Error("Staff member not found.");
    if (membership.status === status) return;
    await tx.tenantStaffMembership.update({
      where: { id: membership.id },
      data: { status },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action:
          status === "SUSPENDED" ? "staff.suspended" : "staff.reactivated",
        entityType: "TenantStaffMembership",
        entityId: membership.id,
        oldValue: { status: membership.status },
        newValue: { status },
      },
      tx,
    );
  });
}

export async function setStaffPermissionOverrides(
  tenantId: string,
  membershipId: string,
  grants: string[],
  revokes: string[],
  actorUserId: string,
): Promise<void> {
  const cleanGrants = grants.filter(isPermissionKey);
  const cleanRevokes = revokes.filter(isPermissionKey);
  await prisma.$transaction(async (tx) => {
    const membership = await tx.tenantStaffMembership.findFirst({
      where: { id: membershipId, tenantId },
    });
    if (!membership) throw new Error("Staff member not found.");
    await tx.tenantStaffMembership.update({
      where: { id: membership.id },
      data: { permissionGrants: cleanGrants, permissionRevokes: cleanRevokes },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "staff.permissions_overridden",
        entityType: "TenantStaffMembership",
        entityId: membership.id,
        oldValue: {
          grants: membership.permissionGrants,
          revokes: membership.permissionRevokes,
        },
        newValue: { grants: cleanGrants, revokes: cleanRevokes },
      },
      tx,
    );
  });
}

export async function updateRolePermissions(
  tenantId: string,
  roleId: string,
  permissions: string[],
  actorUserId: string,
): Promise<void> {
  const clean = permissions.filter(isPermissionKey);
  await prisma.$transaction(async (tx) => {
    const role = await tx.staffRole.findFirst({
      where: { id: roleId, tenantId },
    });
    if (!role) throw new Error("Role not found.");
    await tx.staffRole.update({
      where: { id: role.id },
      data: { permissions: clean },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "role.permissions_changed",
        entityType: "StaffRole",
        entityId: role.id,
        oldValue: { permissions: role.permissions },
        newValue: { permissions: clean },
      },
      tx,
    );
  });
}

export async function createRole(
  tenantId: string,
  name: string,
  permissions: string[],
  actorUserId: string,
): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Role name is required.");
  const clean = permissions.filter(isPermissionKey);
  await prisma.$transaction(async (tx) => {
    const role = await tx.staffRole.create({
      data: { tenantId, name: trimmed, permissions: clean },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "role.created",
        entityType: "StaffRole",
        entityId: role.id,
        newValue: { name: trimmed, permissions: clean },
      },
      tx,
    );
  });
}
