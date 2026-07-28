// Tenant isolation tests (codex §76): services must refuse to operate across
// tenant boundaries even when handed valid ids from another tenant.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createTenant } from "@/server/tenants";
import {
  addStaffMember,
  setStaffRole,
  updateRolePermissions,
} from "@/server/staff";

const RUN = `iso${Date.now()}`;
let tenantAId: string;
let tenantBId: string;
let actorId: string;

beforeAll(async () => {
  const actor = await prisma.user.create({
    data: { email: `${RUN}-actor@test.local`, name: "Test Actor" },
  });
  actorId = actor.id;
  tenantAId = (
    await createTenant({ name: "Iso A", slug: `${RUN}-a`, actorUserId: actorId })
  ).id;
  tenantBId = (
    await createTenant({ name: "Iso B", slug: `${RUN}-b`, actorUserId: actorId })
  ).id;
});

afterAll(async () => {
  await prisma.tenant.deleteMany({
    where: { id: { in: [tenantAId, tenantBId] } },
  });
  await prisma.user.deleteMany({ where: { email: { contains: RUN } } });
  await prisma.auditLog.deleteMany({
    where: { entityId: { in: [tenantAId, tenantBId] } },
  });
  await prisma.$disconnect();
});

async function roleOf(tenantId: string, name: string) {
  const role = await prisma.staffRole.findFirst({ where: { tenantId, name } });
  if (!role) throw new Error("missing seeded role");
  return role;
}

describe("tenant isolation", () => {
  it("new tenants get their own copies of the role templates", async () => {
    const rolesA = await prisma.staffRole.findMany({
      where: { tenantId: tenantAId },
    });
    const rolesB = await prisma.staffRole.findMany({
      where: { tenantId: tenantBId },
    });
    expect(rolesA.length).toBeGreaterThanOrEqual(4);
    expect(rolesB.length).toBeGreaterThanOrEqual(4);
    const idsA = new Set(rolesA.map((r) => r.id));
    for (const role of rolesB) expect(idsA.has(role.id)).toBe(false);
  });

  it("rejects adding staff with a role belonging to another tenant", async () => {
    const roleB = await roleOf(tenantBId, "Super Admin");
    await expect(
      addStaffMember({
        tenantId: tenantAId,
        email: `${RUN}-cross@test.local`,
        name: "Cross Tenant",
        roleId: roleB.id,
        actorUserId: actorId,
      }),
    ).rejects.toThrow(/Role not found/);
  });

  it("one global identity can hold staff memberships in two tenants", async () => {
    const roleA = await roleOf(tenantAId, "Operations");
    const roleB = await roleOf(tenantBId, "Sales");
    const email = `${RUN}-shared@test.local`;
    await addStaffMember({
      tenantId: tenantAId,
      email,
      name: "Shared Identity",
      roleId: roleA.id,
      actorUserId: actorId,
    });
    await addStaffMember({
      tenantId: tenantBId,
      email,
      name: "Shared Identity",
      roleId: roleB.id,
      actorUserId: actorId,
    });
    const users = await prisma.user.findMany({ where: { email } });
    expect(users).toHaveLength(1);
    const memberships = await prisma.tenantStaffMembership.findMany({
      where: { userId: users[0].id },
    });
    expect(memberships.map((m) => m.tenantId).sort()).toEqual(
      [tenantAId, tenantBId].sort(),
    );
  });

  it("rejects changing a member's role to another tenant's role", async () => {
    const email = `${RUN}-shared@test.local`;
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    const membershipA = await prisma.tenantStaffMembership.findUniqueOrThrow({
      where: { tenantId_userId: { tenantId: tenantAId, userId: user.id } },
    });
    const roleB = await roleOf(tenantBId, "Super Admin");
    await expect(
      setStaffRole(tenantAId, membershipA.id, roleB.id, actorId),
    ).rejects.toThrow(/Role not found/);
  });

  it("rejects editing another tenant's role permissions", async () => {
    const roleB = await roleOf(tenantBId, "Sales");
    await expect(
      updateRolePermissions(tenantAId, roleB.id, ["reports:view"], actorId),
    ).rejects.toThrow(/Role not found/);
  });

  it("membership lookups are scoped by (tenantId, userId)", async () => {
    const email = `${RUN}-only-a@test.local`;
    const roleA = await roleOf(tenantAId, "Operations");
    await addStaffMember({
      tenantId: tenantAId,
      email,
      name: "Only A",
      roleId: roleA.id,
      actorUserId: actorId,
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    const inB = await prisma.tenantStaffMembership.findUnique({
      where: { tenantId_userId: { tenantId: tenantBId, userId: user.id } },
    });
    expect(inB).toBeNull();
  });
});
